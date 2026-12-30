const { randomUUID } = require('node:crypto');
const { same, SyncError } = require('./sync-merge');
const engines = ['mysql','postgres'];

// One encrypted login per engine, owner and workspace. Each live table owns
// its own connection, even when several tables reuse the same saved login.
function manager({ vault, owner, id, openSource, notify }) {
  const profiles = new Map();
  const locked = new Set();
  const scope = engine => vault.scope(owner, id, engine);
  if (vault) for (const engine of engines) {
    try {
      const data = scope(engine).load();
      if (data) profiles.set(engine, data);
    } catch { locked.add(engine); }
  }

  function info() {
    const result = { enabled: !!vault };
    for (const engine of engines) {
      const p = profiles.get(engine);
      result[engine] = p ? { database:p.login.database, user:p.login.user, host:p.endpoint.host,
        port:p.endpoint.port, links:p.links.length } : locked.has(engine) ? { locked:true } : null;
    }
    return result;
  }
  function replace(engine, data) {
    scope(engine).save(data);
    profiles.set(engine, data);
  }
  function forget(engine) {
    if (!vault || !engines.includes(engine)) throw new SyncError('Connection storage unavailable.');
    scope(engine).remove();
    profiles.delete(engine);
    locked.delete(engine);
    notify(info());
  }
  async function connect(session, body, alive) {
    const { engine, saved, remember } = body;
    if (!engines.includes(engine) || !vault || locked.has(engine)) return { error:'Saved login unavailable. Check the host key.' };
    const old = profiles.get(engine);
    if (saved && (!old || !same(old.endpoint, session.endpoint)))
      return { error:'The saved host or port changed. Check the endpoint before signing in again.' };
    if (remember && old) return { error:'Forget the existing connection before saving another.' };
    const login = saved ? old.login : { database:body.database, user:body.user, password:body.password };
    const result = await session.request({ action:'connect', ...login, writable:body.writable === true });
    if (result.error) return result;
    if (!alive() || old?.generation !== profiles.get(engine)?.generation) {
      session.close();
      return { error:'Session changed. Reconnect.' };
    }
    if (remember) {
      try { replace(engine, { generation:randomUUID(), endpoint:session.endpoint, login, links:[] }); }
      catch { session.close(); return { error:'Could not save this connection securely.' }; }
      notify(info());
    }
    return { ...result, remembered:true };
  }
  function matches(engine, binding) {
    const p = profiles.get(engine);
    return p && binding && same(p.endpoint, binding.endpoint) && same(p.login, binding.login);
  }
  function update(item, remove = false, blocked = false) {
    if (!item.background) return;
    const p = profiles.get(item.engine);
    if (!matches(item.engine, item.binding)) throw new SyncError('Saved login changed. Reconnect.');
    const links = p.links.filter(link => link.id !== item.id);
    const previous = links.length !== p.links.length;
    if (!remove) {
      const { login: _login, ...source } = item.binding;
      const { id, engine, table, interval, twoWay, revision, columns, digest, keys, count } = item;
      links.push({ id, engine, table, interval, twoWay, revision, columns, digest, keys, count, source,
        autoStart:!!item.autoStart, updated:item.updated, blockedReason:item.blockedReason,
        base:twoWay ? [...item.base.values()] : undefined, blocked, paused:!!item.paused });
    }
    try { replace(item.engine, { ...p, links }); }
    catch { throw new SyncError('Unable to store the sync checkpoint. Verify local disk space.'); }
    if (!previous || remove) notify(info());
  }
  function restore() {
    return [...profiles.values()].flatMap(p => p.links.map(link => ({
      ...link, binding:{ ...link.source, login:p.login }, background:true,
      source:link.source.schema + '.' + link.source.name,
    })));
  }
  async function reopen(item) {
    const { binding, engine, controller: { signal } } = item;
    const session = openSource(engine);
    item.session = session;
    if (!same(session.endpoint, binding.endpoint)) throw new SyncError('Source endpoint changed. Check the saved login.');
    const reply = await session.request({ action:'connect', ...binding.login, writable:item.twoWay });
    if (signal.aborted) { session.close(); signal.throwIfAborted(); }
    if (reply.denied) throw new SyncError('Source login rejected. Check credentials and reconnect.');
    if (reply.error) return false;
    const table = reply.tables.find(t => t.schema === binding.schema && t.name === binding.name);
    if (!table) throw new SyncError('Source table unavailable. Check access and schema.');
    const { view } = await session.request({ action:'browse', table:table.id });
    if (signal.aborted) { session.close(); signal.throwIfAborted(); }
    const current = view && session.binding(view.preview);
    if (!current || current.oid !== binding.oid || current.schema !== binding.schema || current.name !== binding.name ||
        !same(current.fields, binding.fields) || (item.twoWay && !view.twoWay))
      throw new SyncError('Source schema or permissions changed. Review a fresh preview.');
    item.preview = view.preview;
    return true;
  }
  return { info, forget, connect, matches, update, restore, reopen };
}
module.exports = { manager };
