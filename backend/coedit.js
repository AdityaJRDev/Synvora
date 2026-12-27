const { ChangeSet, Text } = require('@codemirror/state');
const { rebaseUpdates } = require('@codemirror/collab');
const { readProject, editProject, checkCode, ProjectError } = require('./project');

const stale = { review: true, error: 'Edit history is unavailable. Keep your edits as a draft and compare with the saved file.' };
const invalid = { error: 'Invalid edit. Keep your changes as a draft.' };

// Check all lengths before constructing a ChangeSet from a network message.
function decode(json, length) {
  if (!Array.isArray(json) || json.length > 8192) throw new RangeError();
  let total = 0;
  for (const part of json) {
    const size = Array.isArray(part) ? part[0] : part;
    if (!Number.isSafeInteger(size) || size < 0) throw new RangeError();
    total += size;
    if (Array.isArray(part) && (part.length > 64001 ||
        part.slice(1).some(line => typeof line !== 'string' || /[\r\n\0]/.test(line) || !line.isWellFormed())))
      throw new RangeError();
  }
  if (total !== length) throw new RangeError();
  const changes = ChangeSet.fromJSON(json);
  if (changes.newLength > 64000) throw new RangeError();
  return changes;
}

function wire({ changes, clientID }) {
  return { changes: changes.toJSON(), clientID };
}

// Keep only a bounded transform log for active workspaces. The project database
// always contains the latest committed text even when this history expires.
function coediting(db, id, clients, history = require('./history').versionHistory(db, id)) {
  const log = [];
  let bytes = 0;
  function forget(fileId) {
    for (let n = log.length - 1; n >= 0; n--) {
      if (log[n].fileId !== fileId) continue;
      bytes -= log[n].size;
      log.splice(n, 1);
    }
  }
  function presence() {
    const people = [...clients].map(s => s.data.editing).filter(Boolean);
    for (const peer of clients) peer.emit('co-presence', people);
  }
  function leave(socket) {
    if (socket.data.editing) {
      delete socket.data.editing;
      presence();
    }
  }
  function active(fileId) {
    return [...clients].some(s => s.data.editing?.fileId === fileId);
  }

  async function sync(socket, { fileId, client, version, changes = [], cursor, exit, recovering, resolution }) {
    if (typeof client !== 'string' || !/^[a-f0-9-]{36}$/.test(client)) return invalid;
    const clientID = socket.data.user.id + ':' + client;
    if (exit) {
      if (socket.data.editing?.clientID === clientID) leave(socket);
      return {};
    }
    if (typeof fileId !== 'string' || !Number.isSafeInteger(version) || version < 0 ||
        !Array.isArray(changes) || changes.length > 64) return invalid;
    const w = await db.workspace(id);
    if (!socket.connected) return {};
    const current = readProject(w);
    const file = current.entries.find(f => f.id === fileId && !f.folder && !f.archive);
    if (!file || version > file.revision) return stale;
    // Under the workspace write queue, a reviewed merge is valid only for the
    // revision the person actually compared. Never rebase a decision silently.
    if (resolution && version !== file.revision)
      return { error: 'The shared file changed. Review the latest version before saving.' };
    if (resolution && changes.length !== 1) return invalid;
    const over = log.filter(item => item.fileId === fileId && item.version >= version);
    if (over.length !== file.revision - version) return stale;

    let revision = file.revision;
    let updates;
    try {
      const doc = Text.of(file.code.replace(/\r\n?/g, '\n').split('\n'));
      let length = over[0]?.changes.length ?? doc.length;
      const incoming = changes.map(json => {
        const step = decode(json, length);
        length = step.newLength;
        return { clientID, changes: step };
      });
      // A second returning writer may have committed since our snapshot.
      // Return those changes for local inspection without committing this batch.
      updates = recovering && over.length ? [] : rebaseUpdates(incoming, over);
      if (updates.length) {
        let text = doc;
        for (const step of updates) {
          text = step.changes.apply(text);
          checkCode(text.toString());
        }
        const { project } = editProject(current, { action: 'save', id: fileId, revision, code: text.toString() }, false);
        // CodeMirror versions count transactions. Persist a whole batch in one atomic commit.
        revision += updates.length;
        project.entries.find(f => f.id === fileId).revision = revision;
        if (!socket.connected) return {};
        if (!await history.commit(socket, w, project, 'co-edit')) return { retry: true };
        const packed = updates.map(wire);
        updates.forEach((step, i) => {
          const size = Buffer.byteLength(JSON.stringify(packed[i]));
          log.push({ ...step, fileId, version: file.revision + i, size });
          bytes += size;
        });
        while (log.length > 512 || bytes > 2 * 1024 * 1024) bytes -= log.shift().size;
        const event = { fileId, from: file.revision, updates: packed, seq: project.seq };
        for (const peer of clients) peer.emit('co-update', event);
      }
    } catch (err) {
      if (err instanceof ProjectError) return { error: err.message };
      if (err instanceof RangeError || err instanceof TypeError) return invalid;
      throw err;
    }
    if (socket.connected && !resolution) {
      const previous = socket.data.editing;
      const position = !over.length && Number.isInteger(cursor) && cursor >= 0 && cursor <= 64000 ? cursor : null;
      socket.data.editing = { fileId, clientID, name: socket.data.user.email, revision, cursor: position };
      if (previous?.clientID !== clientID || previous.cursor !== position || previous.revision !== revision) presence();
    }
    return { from: version, fileId, updates: [...over, ...updates].map(wire), revision };
  }
  return { sync, presence, leave, active, forget };
}
module.exports = { coediting };
