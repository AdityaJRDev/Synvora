const { randomUUID } = require('node:crypto');
const { deflateRawSync, inflateRawSync } = require('node:zlib');
const { readProject, validate, ProjectError } = require('./project');

const budget = 5 * 1024 * 1024;
const metadata = ({ data, ...item }) => item;
const details = (item) => validate(JSON.parse(inflateRawSync(Buffer.from(item.data, 'base64'),
  { maxOutputLength: 4 * 1024 * 1024 }).toString('utf8')));

function snapshot(project, author, label, kind) {
  const data = deflateRawSync(JSON.stringify(project), { level: 1 }).toString('base64');
  return { id: randomUUID(), label, author, kind, seq: project.seq, time: Date.now(), databaseId: project.databaseRef?.id, data };
}

function checkHistory(list, verify = () => {}) {
  if (!Array.isArray(list) || list.length > 30) throw new Error('Invalid history.');
  for (const item of list) {
    if (!item || typeof item.id !== 'string' || typeof item.label !== 'string' ||
        typeof item.author !== 'string' || !Number.isSafeInteger(item.time) ||
        !['auto', 'checkpoint', 'safety'].includes(item.kind) || typeof item.data !== 'string' ||
        item.data.length > budget) throw new Error('Invalid version.');
    const project = details(item);
    if (project.seq !== item.seq || project.databaseRef?.id !== item.databaseId) throw new Error('Invalid version.');
    verify(project);
  }
}

function append(list, item) {
  // Named checkpoints are never evicted by automatic saves.
  let automatic = 0, named = 0, used = 0, reserved = 0;
  return [item, ...list].filter(row => {
    if (row.kind === 'checkpoint') {
      reserved += row.data.length;
      if (++named > 10 || reserved > budget)
        throw new ProjectError('Checkpoint storage is full. Delete an older named checkpoint first.');
      return true;
    }
    used += row.data.length;
    return ++automatic <= 20 && used <= budget;
  });
}

function versionHistory(db, id, onCommit = () => {}) {
  let lastBatch = null;
  function collect(previous, next, project) {
    const keep = new Set([project.databaseRef?.id, ...next.map(r => r.databaseId)]);
    const ids = previous.map(r => r.databaseId).filter(key => key && !keep.has(key));
    if (ids.length) {
      try { require('./pages').retire(db.engineFile(), id, ids); }
      catch (error) { console.warn('Unable to reclaim old database pages.', error.message); }
    }
  }
  async function commit(socket, workspace, project, action) {
    const current = readProject(workspace);
    const now = Date.now();
    const grouped = action === 'co-edit' && lastBatch && now - lastBatch.time < 60000;
    let history, list;
    if (!grouped) {
      list = await db.versions(id);
      if (action === 'purge') {
        // A permanent deletion must not be reversible from an older checkpoint.
        const removed = new Set(current.entries.filter(e => !project.entries.some(next => next.id === e.id)).map(e => e.id));
        history = list.filter(row => !details(row).entries.some(e => removed.has(e.id)));
      } else {
        const label = { 'co-edit': 'Before co-editing', save: 'Before file save', move: 'Before rename or move',
          create: 'Before creation', archive: 'Before archive', restore: 'Before unarchive',
          permissions: 'Before database access change', database: 'Before database change', git: 'Before Git branch update', rollback: 'Before version restore' }[action];
        history = append(list, snapshot(current, socket.data.user.email, label, ['git','rollback'].includes(action) ? 'safety' : 'auto'));
      }
    }
    if (!socket.connected || !await db.saveProject(id, workspace.project, project, history)) return false;
    if (history) collect(list, history, project);
    onCommit();
    if (!grouped) lastBatch = action === 'co-edit' ? { time: now } : null;
    return true;
  }
  async function manage(socket, { action, label, seq, version }, clients, editing) {
    const { owner, user, role } = socket.data;
    if ((!owner && action !== 'create') || role === 'viewer') return { error: 'Only the owner can manage history.' };
    const list = await db.versions(id);
    if (action === 'list') return { versions: list.map(metadata) };
    const chosen = list.find(row => row.id === version);
    if (action !== 'create' && !chosen) return { error: 'Version unavailable. Refresh history.' };
    if (action === 'inspect') return { snapshot: details(chosen) };

    const w = await db.workspace(id);
    const current = readProject(w);
    if (seq !== current.seq) return { error: 'Project changed. Review the current files and try again.' };
    if (!socket.connected) return {};
    try {
      if (action === 'restore-database') {
        const saved = details(chosen);
        if (!saved.databaseRef && !saved.database) return { error: 'No database in this version.' };
        const project = validate({ ...current, seq: current.seq + 1,
          database: saved.database, databaseRef: saved.databaseRef });
        if (!await commit(socket, w, project, 'rollback')) return { error: 'Project changed. Try again.' };
        return { project, restored: true };
      }
      if (action === 'restore') {
        if ([...clients].some(peer => peer.data.editing))
          return { error: 'Ask everyone to leave Co-edit before restoring.' };
        const project = details(chosen);
        // Restoring old content must never restore an older sharing policy.
        project.dbPolicy = current.dbPolicy;
        project.dbAccessRevision = current.dbAccessRevision;
        // Start every file above the previous revision range, including reintroduced files.
        project.seq = Math.max(current.seq, ...current.entries.map(e => e.revision),
          ...project.entries.map(e => e.revision)) + 1;
        for (const file of project.entries) file.revision = project.seq;
        validate(project);
        if (!await commit(socket, w, project, 'rollback')) return { error: 'Project changed. Try again.' };
        for (const file of current.entries) editing.forget(file.id);
        return { project, restored: true };
      }
      let next;
      if (action === 'create') {
        if (typeof label !== 'string' || !label.trim() || label.length > 64 || /[\x00-\x1f]/.test(label))
          return { error: 'Enter a checkpoint name of 1–64 characters.' };
        next = append(list, snapshot(current, user.email, label.trim(), 'checkpoint'));
      } else if (action === 'delete' && chosen.kind === 'checkpoint') {
        next = list.filter(row => row.id !== version);
      } else return { error: 'Invalid history action.' };
      if (!await db.saveVersions(id, w.project, next)) return { error: 'Project changed. Try again.' };
      collect(list, next, current);
      return owner ? { versions: next.map(metadata) } : { ok: true };
    } catch (err) {
      if (err instanceof ProjectError) return { error: err.message };
      throw err;
    }
  }
  return { commit, manage };
}

module.exports = { versionHistory, checkHistory };
