const { readFile, stat, rm } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const { sql } = require('./runner');
const { indexRows, equivalent, compare, resolve, same, SyncError } = require('./sync-merge');

const maxLinks = 4;
const intervals = [5, 15, 60, 300, 900, 3600];
const conflict = 'Project data or permissions changed. Sync stopped to preserve local changes.';
async function sourceRows(snapshot, item) {
  if (snapshot.page.count > 2000 || (await stat(snapshot.path)).size > 1048576)
    throw new SyncError('Two-way sync supports up to 2,000 rows and 1 MiB. Use a one-way copy for larger tables.');
  const lines = (await readFile(snapshot.path, 'utf8')).split('\n');
  if (lines.pop() !== '' || lines.length !== snapshot.page.count) throw Error();
  return indexRows(lines.map(line => JSON.parse(line)), item.keys, snapshot.page.columns.length);
}

// One host scheduler per workspace shares its status across owner windows. No credentials, row comparisons
// or review decisions are sent to other participants or stored in project JSON.
function synchronizer({ id, socket, running, read, databaseFor, persist, take, record, manager }) {
  const links = new Map();
  function status(item, state, message) {
    if (!socket.connected || (item.controller.signal.aborted && !['stopped','error'].includes(state))) return;
    const plan = item.plan;
    item.status = {
      autoStart:!!item.autoStart, background:!!item.background, attempts:item.attempts || 0, paused:!!item.paused, blocked:!!item.blocked,
      linkId: item.id, state, message, table: item.table, engine: item.engine, interval: item.interval,
      source: item.source, twoWay: item.twoWay, count: item.count, checked: item.checked, updated: item.updated,
      review: plan && { token: plan.token, count: plan.changes.length,
        conflicts: plan.changes.filter(c => c.conflicts.length).length },
    };
    socket.emit('database-sync-status', item.status);
  }
  function finish(item, error, keep = false) {
    if (!item || !links.has(item.id)) return;
    clearTimeout(item.timer);
    if (error && item.background && item.persisted) {
      // A failed automatic check must stay visible when nobody is in the
      // editor. Require an explicit stop before a new binding can be created.
      item.session?.close();
      item.plan = null;
      item.blocked = true;
      item.blockedReason = error;
      try { manager.update(item, false, true); }
      catch { error += ' Could not save this warning. Check the host storage.'; }
      record('Sync blocked', 'Failed');
      status(item, 'blocked', error);
      return;
    }
    links.delete(item.id);
    item.controller.abort();
    item.session?.close();
    item.plan = null;
    if (item.background && !keep && item.persisted) {
      try { manager.update(item, true); }
      catch { error = 'Cannot remove saved link. Forget this login before reopening the workspace.'; }
    }
    status(item, error ? 'error' : 'stopped', error || 'Stopped. The last saved copy stays in the project.');
    if (error) record('Sync stopped', 'Failed');
  }
  function stop() { for (const item of links.values()) finish(item, null, true); }
  function detach(client) {
    for (const item of links.values()) if (!item.background && item.client === client) finish(item);
  }
  function forget(engine) {
    if ([...links.values()].some(i => i.engine === engine && i.pending && i.plan))
      return { error:'Wait for the source transaction to finish.' };
    manager.forget(engine);
    for (const item of links.values()) if (item.engine === engine) finish(item, null, true);
    return {};
  }
  function retry(item) {
    item.session?.close();
    item.needsLogin = true;
    item.attempts = (item.attempts || 0) + 1;
    item.delay = Math.min(120, 5 * 2 ** (item.attempts - 1));
    if (item.attempts >= 6) {
      item.paused = true;
      if (item.persisted) manager.update(item);
      return status(item, 'paused', 'Source unavailable after six attempts. Check the server and resume.');
    }
    status(item, 'retrying', 'Source unavailable. Reconnecting in ' + item.delay + ' seconds.');
  }
  function activate(mode) {
    for (const item of links.values()) {
      if (item.idle && (mode === 'workspace' || (mode === 'signin' && item.autoStart))) {
        item.idle = false;
        void tick(item);
      }
    }
  }
  function restore(mode = 'workspace') {
    for (const link of manager.restore()) {
      if (links.has(link.id) || links.size >= maxLinks) continue;
      const item = { ...link, persisted:true, needsLogin:true, controller:new AbortController(),
        base:link.twoWay ? indexRows(link.base, link.keys, link.columns.length) : undefined };
      links.set(item.id, item);
      if (item.blocked) status(item, 'blocked', item.blockedReason || 'An earlier transaction was interrupted. Check both copies and stop this link before relinking.');
      else if (item.paused) status(item, 'paused', 'Paused. Your last saved copy remains available.');
      else {
        item.idle = true;
        status(item, 'idle', 'Ready to start.');
      }
    }
    activate(mode);
  }
  function schedule(item) {
    clearTimeout(item.timer);
    if (!links.has(item.id) || item.paused || item.blocked || item.idle) return;
    if (item.plan) {
      item.timer = setTimeout(() => item.background ? tick(item) : finish(item, 'Review expired. Local changes are preserved. Reconnect to sync again.'), 290000).unref();
    } else {
      // Long schedules exceed the connector's five-minute idle lifetime.
      if (item.interval >= 300 && item.binding && !item.needsLogin) {
        item.session?.close();
        item.needsLogin = true;
      }
      item.timer = setTimeout(() => tick(item), (item.delay || item.interval) * 1000).unref();
    }
  }
  function permitted(item, project) {
    return (project.dbAccessRevision || 0) === item.revision;
  }
  async function inspect(item, project) {
    const local = await sql('', item.controller.signal, {
      database: databaseFor(project), action: 'read-mirror', table: item.table,
      page: { columns: item.columns, twoWay: item.twoWay },
    });
    if (!local.ok) throw new SyncError('Cannot check the linked table. Check schema, size, triggers and foreign keys.');
    return local;
  }
  async function tick(item) {
    if (!item || !links.has(item.id) || item.pending || item.paused || item.blocked) return;
    clearTimeout(item.timer);
    item.plan = null;
    const wait = () => status(item, 'waiting', 'Database busy. Retrying on the next check.');
    if (running.has(id) || running.size >= 4) {
      wait();
      schedule(item);
      return;
    }
    let reserved = false, path;
    item.pending = true;
    const { signal } = item.controller;
    status(item, 'checking', 'Reading the source table…');
    try {
      if (!permitted(item, await read())) return finish(item, conflict);
      signal.throwIfAborted();
      if (item.needsLogin) {
        if (!await manager.reopen(item)) return retry(item);
        item.needsLogin = false;
      }
      signal.throwIfAborted();
      const snapshot = await item.session.exportTable(item.preview, signal, true);
      path = snapshot.path;
      signal.throwIfAborted();
      if (snapshot.error && snapshot.retry && item.binding) return retry(item);
      if (snapshot.error) return finish(item, snapshot.error);
      item.attempts = item.delay = 0;
      const project = await read();
      signal.throwIfAborted();
      if (!permitted(item, project)) return finish(item, conflict);
      if (running.has(id) || running.size >= 4) return wait();
      running.add(id);
      reserved = true;
      const first = !item.columns;
      const { columns, count } = snapshot.page;
      if (!first && !same(columns, item.columns)) return finish(item, 'Source schema changed. Reconnect.');
      const newSnapshot = first || snapshot.digest !== item.digest;
      let changed = newSnapshot;
      const checkLocal = !first && item.ref !== project.databaseRef?.id;
      const local = checkLocal ? await inspect(item, project) : null;
      let source;
      if (item.twoWay) {
        source = await sourceRows(snapshot, item);
        if (!first) {
          let current, changes;
          try {
            current = local ? indexRows(local.rows, item.keys, columns.length) : item.base;
            changes = compare(item.base, current, source);
          } catch (error) {
            if (!(error instanceof SyncError)) throw error;
            return status(item, 'waiting', error.message);
          }
          if (changes.length) {
            signal.throwIfAborted();
            item.checked = Date.now();
            item.plan = { token: randomUUID(), changes, columns, keys: item.keys, local: current, source };
            record('Sync review ready', 'Success');
            return status(item, 'review', 'Owner review required');
          }
          changed = !equivalent(current, source);
        }
      } else if (local && local.digest !== item.digest) return finish(item, conflict);
      if (changed) {
        const result = await sql('', signal, {
          database: databaseFor(project), action: 'copy-table', table: item.table, upload: path,
          page: { ...snapshot.page, refresh: !first },
        });
        if (!result.ok || !result.image) return finish(item, 'Copy failed. Check the destination name, space and source size.');
        if (!await persist(project.seq, result.image, signal)) {
          if (!signal.aborted) wait();
          return;
        }
        item.ref = result.image.id;
        item.updated = Date.now();
        record(item.engine + ' sync saved', 'Success');
      } else item.ref = project.databaseRef?.id;
      item.digest = snapshot.digest;
      item.columns = columns;
      item.base = source;
      item.count = count;
      if (item.background && !signal.aborted && (newSnapshot || changed || !item.persisted)) {
        manager.update(item);
        item.persisted = true;
      }
      item.checked = Date.now();
      if (!signal.aborted) status(item, 'live', 'Live');
    } catch (e) {
      if (!signal.aborted) finish(item, e instanceof SyncError ? e.message : 'Sync interrupted. Check the source and reconnect.');
    } finally {
      if (reserved) running.delete(id);
      // A completion status enables the next request. Release the link before
      // awaiting cleanup of this check's uniquely named temporary snapshot.
      item.pending = false;
      schedule(item);
      if (path) await rm(path, { force: true, maxRetries: 3 }).catch(() => record('Sync cleanup', 'Failed'));
    }
  }

  async function apply(item, body) {
    const plan = item.plan;
    if (body.confirm !== true || !plan || plan.token !== body.token)
      return { error: 'Review and confirm the current batch.' };
    if (running.has(id) || running.size >= 4) return { error: 'Database busy. Try again shortly.' };
    let resolved;
    try { resolved = resolve(plan, body.choices); }
    catch (e) { return { error: e instanceof SyncError ? e.message : 'Invalid choices.' }; }
    item.pending = true;
    running.add(id);
    clearTimeout(item.timer);
    const { signal } = item.controller;
    let committed = false;
    try {
      const project = await read();
      if (!permitted(item, project)) throw new SyncError(conflict);
      const current = await inspect(item, project);
      if (!equivalent(indexRows(current.rows, item.keys, item.columns.length), plan.local))
        throw new SyncError('Project rows changed. Check again for a new comparison.');
      let image;
      if (!equivalent(resolved.desired, plan.local)) {
        const result = await sql('', signal, { database: databaseFor(project), table: item.table,
          action: 'copy-table', page: { columns: item.columns, rows: [...resolved.desired.values()], refresh: true } });
        if (!result.ok || !result.image) throw new SyncError('Cannot prepare local changes. Check the project capacity.');
        image = result.image;
      }
      const saved = await persist(project.seq, image, signal, async () => {
        // A crash during COMMIT must never cause a replay on the next launch.
        if (item.background) manager.update(item, false, true);
        await item.session.apply(item.preview, plan, resolved, signal);
        committed = true;
      });
      if (!saved) throw new SyncError('Project changed. Check again for a new comparison.');
      item.base = resolved.desired;
      item.ref = image?.id || project.databaseRef.id;
      item.count = resolved.desired.size;
      item.updated = item.checked = Date.now();
      item.plan = null;
      if (item.background && !signal.aborted) manager.update(item);
      status(item, 'live', 'Applied · ' + resolved.writes.length + (resolved.writes.length === 1 ? ' source change' : ' source changes'));
      return { applied: true };
    } catch (e) {
      if (committed || !(e instanceof SyncError) || /unknown|expired|permissions changed/i.test(e.message)) {
        const error = committed ? 'Source committed. Local save failed. Check both copies before reconnecting.' :
          e instanceof SyncError ? e.message : 'Connection interrupted. Check both copies before reconnecting.';
        finish(item, error);
        return { error };
      }
      item.plan = null;
      if (item.background && !signal.aborted) {
        try { manager.update(item); }
        catch { finish(item, 'Checkpoint unavailable. Check both copies.'); return { error:'Checkpoint unavailable.' }; }
      }
      status(item, 'waiting', e.message);
      return { error: e.message };
    } finally {
      running.delete(id);
      item.pending = false;
      schedule(item);
    }
  }

  async function request(body, client = socket, claim = take) {
    const { action, engine, preview, table, seq, interval, confirm, twoWay = false } = body;
    if (!client.data.owner) return { error: 'Only the owner can sync external tables.' };
    if (action !== 'start') {
      const item = body.linkId ? links.get(body.linkId) : links.size === 1 ? links.values().next().value : null;
      if (!item) return { error: 'Choose an active link.' };
      if (action === 'stop') {
        if (item.pending && item.plan) return { error: 'Wait for the source transaction to finish.' };
        finish(item);
        return {};
      }
      if (item.pending && action !== 'review') return { error: 'Sync is already running.' };
      if (item.blocked) return { error:'Check both copies and stop this link.' };
      if (action === 'configure') {
        if (!item.background || !item.persisted || !intervals.includes(interval) || typeof body.autoStart !== 'boolean')
          return { error:'Choose a supported schedule for a saved background link.' };
        const old = { interval:item.interval, autoStart:item.autoStart };
        item.interval = interval;
        item.autoStart = body.autoStart;
        try { manager.update(item); }
        catch { Object.assign(item, old); return { error:'Could not save the new schedule.' }; }
        status(item, item.status.state, item.status.message);
        if (!item.plan && !item.delay && old.interval !== interval) schedule(item);
        return {};
      }
      if (action === 'pause' || action === 'resume') {
        const paused = action === 'pause';
        if (!paused && item.idle) {
          item.idle = false;
          void tick(item);
          return {};
        }
        if (paused === !!item.paused) return {};
        item.paused = paused;
        if (item.persisted) {
          try { manager.update(item); }
          catch { item.paused = !paused; return { error:'Unable to save the pause setting.' }; }
        }
        clearTimeout(item.timer);
        item.idle = false;
        item.plan = null;
        if (paused) {
          if (item.binding) { item.session?.close(); item.needsLogin = true; }
          status(item, 'paused', 'Paused. Your last saved copy remains available.');
        } else {
          item.attempts = item.delay = 0;
          void tick(item);
        }
        return {};
      }
      if (item.paused || item.idle) return { error:'Resume this link first.' };
      if (action === 'refresh') { void tick(item); return {}; }
      if (action === 'apply') return apply(item, body);
      if (action === 'review' && item.plan && body.token === item.plan.token) {
        const plan = item.plan;
        if (!permitted(item, await read())) { finish(item, conflict); return { error: conflict }; }
        if (item.plan !== plan || !Number.isInteger(body.index) || !plan.changes[body.index])
          return { error: 'Choose a current row.' };
        return { change: plan.changes[body.index], columns: plan.columns };
      }
      return { error: 'Check the latest sync status.' };
    }
    if (!['mysql','postgres'].includes(engine) || !intervals.includes(interval) || typeof twoWay !== 'boolean' ||
        confirm !== true || typeof table !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/i.test(table) || /^sqlite_/i.test(table))
      return { error: 'Choose a new table name, refresh interval and confirm the sync.' };
    const project = await read();
    if (!client.connected || !socket.connected || project.seq !== seq) return { error: 'Project changed. Refresh the preview first.' };
    if (links.size >= maxLinks) return { error: 'Stop a link before adding another. Four tables are already linked.' };
    if ([...links.values()].some(item => item.table.toLowerCase() === table.toLowerCase()))
      return { error: 'That project table is already linked.' };
    const session = claim(engine, preview, twoWay);
    if (!session) return { error: 'Refresh the preview. Two-way sync needs writes and a supported primary key.' };
    const view = session.page?.(preview);
    if (twoWay && (!view?.twoWay || !view.keys?.length || !session.apply)) {
      session.close();
      return { error: 'Two-way sync requires a writable table with a primary key.' };
    }
    const binding = session.binding?.(preview);
    const background = body.background === true;
    if (background && !manager?.matches(engine, binding)) {
      session.close();
      return { error:'Connect with a saved login before enabling background sync.' };
    }
    const item = { id: randomUUID(), session, engine, table, interval, preview, background, binding,
      autoStart:background && body.autoStart === true,
      client:background ? undefined : client, revision: project.dbAccessRevision || 0,
      twoWay, keys: view?.keys, source: view?.source, controller: new AbortController() };
    links.set(item.id, item);
    void tick(item);
    return { started: true, linkId: item.id };
  }
  return { request, stop, detach, restore, activate, forget, list:() => [...links.values()].map(i => i.status).filter(Boolean) };
}
module.exports = { synchronizer };
