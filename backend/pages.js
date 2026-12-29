const { DatabaseSync } = require('node:sqlite');
const { randomUUID } = require('node:crypto');

const block = 65536;
const capacity = 1024 ** 3;

// Only fixed host SQL touches the library. Project SQL runs in a separate
// WebAssembly machine, whose entire disk is one logical SQLite file.
function storage(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF; PRAGMA temp_store=FILE;');
  db.exec('CREATE TABLE IF NOT EXISTS engine_versions(workspace TEXT, id TEXT, bytes INTEGER, blocks TEXT, PRIMARY KEY(workspace,id));' +
    'CREATE TABLE IF NOT EXISTS engine_blocks(workspace TEXT, id TEXT, data BLOB, PRIMARY KEY(workspace,id));');
  return db;
}

function pages({ file, workspace, ref, legacy }) {
  const db = storage(file);
  const version = ref && db.prepare('SELECT bytes, blocks FROM engine_versions WHERE workspace=? AND id=?').get(workspace, ref.id);
  if (ref && (!version || version.bytes !== ref.bytes)) {
    db.close();
    throw new Error('Database version unavailable. Restore a library backup.');
  }
  let size = version?.bytes || 0;
  const blocks = version ? JSON.parse(version.blocks) : [];
  db.exec('CREATE TEMP TABLE stage(n INTEGER PRIMARY KEY,id TEXT,data BLOB)');
  const load = db.prepare('SELECT data FROM engine_blocks WHERE workspace=? AND id=?');
  const staged = db.prepare('SELECT id,data FROM temp.stage WHERE n=?');
  const save = db.prepare('INSERT OR REPLACE INTO temp.stage VALUES(?,?,?)');
  const cache = new Map();
  let changed = false;
  function flush(n, entry) {
    if (!entry.dirty) return;
    const id = randomUUID();
    save.run(n, id, entry.data);
    blocks[n] = id;
    entry.dirty = false;
  }
  function get(n) {
    let entry = cache.get(n);
    if (entry) cache.delete(n);
    else {
      if (cache.size >= 32) {
        const [index, oldest] = cache.entries().next().value;
        flush(index, oldest);
        cache.delete(index);
      }
      const data = blocks[n] ? (staged.get(n) || load.get(workspace, blocks[n]))?.data : Buffer.alloc(block);
      if (data?.length !== block) throw new Error('Missing database block.');
      entry = { data };
    }
    cache.set(n, entry);
    return entry;
  }
  function transfer(bytes, offset, write) {
    if (offset < 0 || offset + bytes.length > capacity) throw new Error('Database exceeds 1 GiB.');
    for (let i = 0; i < bytes.length;) {
      const at = (offset + i) % block;
      const entry = get(Math.floor((offset + i) / block));
      const step = Math.min(block - at, bytes.length - i);
      if (write) {
        entry.dirty = changed = true;
        entry.data.set(bytes.subarray(i, i + step), at);
      } else bytes.set(entry.data.subarray(at, at + step), i);
      i += step;
    }
    if (write) size = Math.max(size, offset + bytes.length);
  }
  if (legacy) transfer(Buffer.from(legacy, 'base64'), 0, true);
  return {
    transfer, get size() { return size; },
    truncate(n) {
      if (n < 0 || n > capacity) throw new Error('Invalid database size.');
      const end = Math.ceil(n / block);
      db.prepare('DELETE FROM temp.stage WHERE n>=?').run(end);
      for (const key of cache.keys()) if (key >= end) cache.delete(key);
      blocks.length = end;
      if (n % block) {
        const last = get(end - 1);
        last.data.fill(0, n % block);
        last.dirty = true;
      }
      size = n;
      changed = true;
    },
    publish() {
      if (!changed) return;
      for (const [n, entry] of cache) flush(n, entry);
      const id = randomUUID();
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare('INSERT INTO engine_blocks SELECT ?,id,data FROM temp.stage').run(workspace);
        db.prepare('INSERT INTO engine_versions VALUES(?,?,?,?)').run(workspace, id, size, JSON.stringify(blocks));
        db.exec('COMMIT');
        return { id, bytes: size };
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    close() { db.close(); },
  };
}

// Delete only explicitly retired versions. Other workers may be preparing
// new versions concurrently, before their project sequence check completes.
function retire(file, workspace, ids) {
  if (!ids.length) return;
  const db = storage(file);
  try {
    db.exec('BEGIN IMMEDIATE');
    const drop = db.prepare('DELETE FROM engine_versions WHERE workspace=? AND id=?');
    for (const id of ids) drop.run(workspace, id);
    db.prepare('DELETE FROM engine_blocks WHERE workspace=? AND id NOT IN (' +
      'SELECT value FROM engine_versions,json_each(blocks) WHERE workspace=?)').run(workspace, workspace);
    db.exec('COMMIT');
  } finally { db.close(); }
}

module.exports = { pages, retire, capacity };
