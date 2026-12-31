const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { DatabaseSync, backup } = require('node:sqlite');

const tables = {
  users: '_id,email,passwordHash',
  workspaces: '_id,tenantId,name,layout,code,revision',
  members: 'workspaceId,userId',
  messages: '_id,workspaceId,sender,message,timestamp',
};

function checkLibrary(db) {
  db.exec('PRAGMA trusted_schema=OFF');
  const objects = db.prepare("SELECT type, name, sql FROM sqlite_schema WHERE type != 'index'").all();
  const schema = objects.some(row => row.name === 'engine_versions') ? {
    ...tables, engine_versions: 'workspace,id,bytes,blocks', engine_blocks: 'workspace,id,data',
  } : tables;
  const allowed = { ...schema };
  if (objects.some(row => row.name === 'database_audit')) allowed.database_audit = 'workspace,time,actor,operation,outcome';
  if (objects.some(row => row.name === 'workspace_home')) allowed.workspace_home = 'userId,workspaceId,pinned,archived,opened';
  if (objects.length !== Object.keys(allowed).length || objects.some(row =>
    row.type !== 'table' || !Object.hasOwn(allowed, row.name) || !/^CREATE TABLE /i.test(row.sql))) {
    throw new Error('Choose a Synvora SQLite library from a compatible version.');
  }
  const checked = new Set();
  function verify(workspace, project) {
    const ref = project.databaseRef;
    if (!ref || checked.has(workspace + '/' + ref.id)) return;
    const row = db.prepare('SELECT bytes,blocks FROM engine_versions WHERE workspace=? AND id=?').get(workspace, ref.id);
    if (row?.bytes !== ref.bytes || JSON.parse(row.blocks).length !== Math.ceil(ref.bytes / 65536) ||
        db.prepare('SELECT 1 FROM json_each(?) b LEFT JOIN engine_blocks e ON e.workspace=? AND e.id=b.value ' +
          'WHERE e.data IS NULL OR length(e.data)<>65536 LIMIT 1').get(row.blocks, workspace))
      throw new Error('Incomplete project database in this backup.');
    checked.add(workspace + '/' + ref.id);
  }
  for (const [name, columns] of Object.entries(allowed)) {
    const fields = db.prepare('PRAGMA table_xinfo(' + name + ')').all();
    const actual = fields.map(row => row.name).join(',');
    const upgraded = name === 'workspaces' && [',project', ',project,history', ',history', ',history,project']
      .some(suffix => actual === columns + suffix);
    if ((!upgraded && actual !== columns) || fields.some(row => row.hidden)) {
      throw new Error('This library uses a different Synvora data format.');
    }
    if (upgraded && fields.some(row => row.name === 'history')) {
      const { checkHistory } = require('../backend/history.js');
      for (const row of db.prepare('SELECT _id,history FROM workspaces WHERE history IS NOT NULL').iterate())
        checkHistory(JSON.parse(row.history), project => verify(row._id, project));
    }
    if (upgraded && fields.some(row => row.name === 'project')) {
      const { validate } = require('../backend/project.js');
      for (const row of db.prepare('SELECT _id,project FROM workspaces WHERE project IS NOT NULL').iterate()) {
        verify(row._id, validate(JSON.parse(row.project)));
      }
    }
  }
  for (const row of db.prepare('SELECT layout FROM workspaces').iterate()) {
    const layout = JSON.parse(row.layout);
    if (!layout || typeof layout !== 'object' || Array.isArray(layout) ||
        Object.entries(layout).some(([key, point]) =>
          !['editor', 'console', 'chat'].includes(key) || !point ||
          ![point.x, point.y].every(v => Number.isFinite(v) && Math.abs(v) <= 5000))) {
      throw new Error('Invalid workspace layout in this library.');
    }
  }
  if (db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('This library failed its integrity check.');
  }
}

// Use SQLite's snapshot API so committed changes in a WAL are included.
// Reserve the target exclusively. Never overwrite a different library or an old backup.
async function copyLibrary(source, target) {
  const db = new DatabaseSync(source, { readOnly: true });
  try {
    checkLibrary(db);
    fs.closeSync(fs.openSync(target, 'wx', 0o600));
    try {
      await backup(db, target);
      const copy = new DatabaseSync(target);
      try {
        copy.exec('PRAGMA journal_mode=DELETE');
        checkLibrary(copy);
      } finally { copy.close(); }
    } catch (err) {
      fs.unlinkSync(target);
      throw err;
    }
  } finally { db.close(); }
}

// Reuse the original profile in place, including its active library and SQLite journals.
function desktopProfile(appData, current) {
  const legacy = path.join(appData, 'Nexus');
  const hasLibrary = root => {
    const dir = path.join(root, 'Libraries');
    return fs.existsSync(dir) && fs.readdirSync(dir).some(name => name === 'active.json' || name.endsWith('.sqlite'));
  };
  return !hasLibrary(current) && hasLibrary(legacy) ? legacy : current;
}

function libraries(root) {
  fs.mkdirSync(root, { recursive: true });
  const pointer = path.join(root, 'active.json');
  const list = () => fs.readdirSync(root, { withFileTypes: true })
    .filter(item => item.isFile() && item.name.endsWith('.sqlite') && !item.name.endsWith('.pre-project.sqlite'))
    .map(item => item.name).sort();
  const original = list().includes('Nexus.sqlite') && !list().includes('Synvora.sqlite') ? 'Nexus.sqlite' : 'Synvora.sqlite';
  function active() {
    if (!fs.existsSync(pointer)) return original;
    const name = JSON.parse(fs.readFileSync(pointer, 'utf8'));
    if (!list().includes(name)) throw new Error('Active library missing. Check ' + root);
    return name;
  }
  function select(name) {
    if (!list().includes(name)) throw new Error('Choose an existing Synvora library.');
    const db = new DatabaseSync(path.join(root, name), { readOnly: true });
    try { checkLibrary(db); } finally { db.close(); }
    const temp = pointer + '.' + randomUUID();
    fs.writeFileSync(temp, JSON.stringify(name), { flag: 'wx' });
    fs.renameSync(temp, pointer);
  }
  return {
    root, active, list, select, original,
    current: () => path.join(root, active()),
    async importCopy(source) {
      const date = new Date().toISOString().slice(0, 10);
      const name = 'Imported ' + date + ' ' + randomUUID().slice(0, 6) + '.sqlite';
      await copyLibrary(source, path.join(root, name));
      return name;
    },
  };
}

module.exports = { desktopProfile, libraries, copyLibrary };
