const { rm } = require('node:fs/promises');
const { sql } = require('./runner');

// One link per owner socket. A link owns its source session and its destination
// version. No connection information or scheduling state enters the project.
function synchronizer({ id, socket, running, read, databaseFor, persist, take, record }) {
  let link;
  const conflict = 'Project data or permissions changed. Sync stopped to preserve local changes.';
  function status(item, state, message) {
    if (socket.connected) socket.emit('database-sync-status', {
      state, message, table: item.table, engine: item.engine, interval: item.interval,
      count: item.count, checked: item.checked, updated: item.updated,
    });
  }
  function stop(error, current = link) {
    if (!current || current !== link) return;
    link = undefined;
    clearTimeout(current.timer);
    current.controller.abort();
    current.session.close();
    status(current, error ? 'error' : 'stopped', error || 'Stopped. The last saved copy stays in the project.');
    if (error) record('Sync stopped', 'Failed');
  }
  function schedule(item) {
    if (link === item) item.timer = setTimeout(() => tick(item), item.interval * 1000).unref();
  }
  function matches(item, project) {
    return project.databaseRef?.id === item.ref && (project.dbAccessRevision || 0) === item.revision &&
      (!!item.digest || project.seq === item.start);
  }
  async function tick(item) {
    if (!item || item !== link || item.pending) return { error: 'No idle sync is available.' };
    clearTimeout(item.timer);
    if (running.has(id) || running.size >= 4) {
      status(item, 'waiting', 'Database busy. Retrying on the next check.');
      schedule(item);
      return {};
    }
    let reserved = false;
    item.pending = true;
    const { signal } = item.controller;
    status(item, 'checking', 'Reading the source table…');
    let path;
    try {
      const before = await read();
      if (signal.aborted) return;
      if (!matches(item, before)) return stop(conflict, item);
      const snapshot = await item.session.exportTable(item.preview, signal, true);
      path = snapshot.path;
      if (signal.aborted) return;
      if (snapshot.error) return stop(snapshot.error, item);
      const project = await read();
      if (signal.aborted) return;
      if (!matches(item, project)) return stop(conflict, item);
      if (snapshot.digest !== item.digest) {
        // Don't occupy a project execution slot during network I/O.
        if (running.has(id) || running.size >= 4)
          return status(item, 'waiting', 'Database busy. Retrying on the next check.');
        running.add(id);
        reserved = true;
        const result = await sql('', signal, {
          database: databaseFor(project), action: 'copy-table', table: item.table, upload: path,
          page: { ...snapshot.page, refresh: !!item.digest },
        });
        if (signal.aborted) return;
        if (!result.ok || !result.image) return stop('Copy failed. Check the destination name, space and source size.');
        if (!await persist(project.seq, result.image, signal)) {
          if (signal.aborted) return;
          // File saves can advance the project without touching SQLite.
          if (item.digest && matches(item, await read())) {
            if (!signal.aborted) status(item, 'waiting', 'Project busy. Retrying on the next check.');
            return;
          }
          return stop(conflict, item);
        }
        item.ref = result.image.id;
        item.digest = snapshot.digest;
        item.count = result.imported;
        item.updated = Date.now();
        record(item.engine + ' sync saved', 'Success');
      }
      item.checked = Date.now();
      if (item === link) status(item, 'live', 'Live');
    } catch {
      if (!signal.aborted) stop('Sync interrupted. Check the source and reconnect.');
    } finally {
      if (reserved) running.delete(id);
      item.pending = false;
      if (path) await rm(path, { force: true, maxRetries: 3 }).catch(() => record('Sync cleanup', 'Failed'));
      schedule(item);
    }
    return {};
  }
  async function request({ action, engine, preview, table, seq, interval, confirm }) {
    if (!socket.data.owner) return { error: 'Only the owner can sync external tables.' };
    if (action === 'stop') { stop(); return {}; }
    if (action === 'refresh') {
      if (!link || link.pending) return { error: 'No idle sync is available.' };
      void tick(link);
      return {};
    }
    if (action !== 'start' || !['mysql','postgres'].includes(engine) || ![5,15,60].includes(interval) ||
        confirm !== true || typeof table !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/i.test(table) || /^sqlite_/i.test(table))
      return { error: 'Choose a new table name, refresh interval and confirm the sync.' };
    const project = await read();
    if (!socket.connected || project.seq !== seq) return { error: 'Project changed. Refresh the preview first.' };
    if (link) return { error: 'Stop the current sync first.' };
    const session = take(engine, preview);
    if (!session) return { error: 'Refresh the source preview before syncing.' };
    link = { session, engine, table, interval, preview, start: seq, revision: project.dbAccessRevision || 0,
      ref: project.databaseRef?.id, controller: new AbortController() };
    // Existing databases are allowed, but the first copy must CREATE a new table.
    void tick(link);
    return { started: true };
  }
  return { request, stop };
}
module.exports = { synchronizer };
