const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { sqliteStore } = require('../../backend/config/db');
const { createHub, defaultDatabase } = require('../../backend/server');
const { readProject, editProject } = require('../../backend/project');
const { desktopProfile, libraries, copyLibrary } = require('../library.cjs');
const { once } = require('node:events');
const { fork } = require('node:child_process');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'synvora-libraries-'));
  t.after(() => {
    for (const name of fs.readdirSync(root)) fs.unlinkSync(path.join(root, name));
    fs.rmdirSync(root);
  });
  return libraries(root);
}

test('Synvora reuses Nexus libraries and keeps new profiles independent', t => {
  const root = fixture(t).root;
  const current = path.join(root, 'Synvora');
  const old = path.join(root, 'Nexus');
  const dir = path.join(old, 'Libraries');
  const legacyFile = path.join(dir, 'Nexus.sqlite');
  const freshFile = path.join(current, 'Libraries', 'Synvora.sqlite');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.dirname(freshFile), { recursive: true });
  assert.equal(desktopProfile(root, current), current);
  assert.equal(defaultDatabase(root), path.join(root, 'synvora.sqlite'));
  const browserFile = path.join(root, 'nexus.sqlite');
  fs.writeFileSync(browserFile, '');
  assert.equal(defaultDatabase(root), browserFile);
  const original = sqliteStore(legacyFile);
  original.createUser({ _id: 'me', email: 'me@example.org', passwordHash: 'test' });
  original.createWorkspace({ _id: 'w', tenantId: 'me', name: 'Project', code: '42' });
  original.close();
  assert.equal(desktopProfile(root, current), old);
  const inherited = libraries(dir);
  assert.equal(inherited.current(), legacyFile);
  inherited.select('Nexus.sqlite');
  const reopened = sqliteStore(libraries(dir).current());
  try { assert.equal(reopened.workspace('w').code, '42'); } finally { reopened.close(); }
  const fresh = libraries(path.dirname(freshFile));
  assert.equal(fresh.current(), freshFile);
  sqliteStore(fresh.current()).close();
  assert.equal(desktopProfile(root, current), current);
  for (const file of [legacyFile, freshFile, path.join(dir, 'active.json')]) fs.unlinkSync(file);
  for (const folder of [dir, old, path.dirname(freshFile), current]) fs.rmdirSync(folder);
});

test('an interrupted transaction preserves committed projects and chat in the library and backup', async t => {
  const store = fixture(t);
  const file = store.current();
  const backup = path.join(store.root, 'snapshot.backup');
  const child = fork(path.join(__dirname, 'interrupted-writer.cjs'), [file], { windowsHide: true });
  const exit = once(child, 'exit');
  const [state] = await Promise.race([once(child, 'message'), exit]);
  assert.equal(state, 'transaction open');
  assert.ok(child.kill('SIGKILL'));
  await exit;
  assert.ok(fs.statSync(file + '-wal').size > 0);
  // Capture the snapshot before a writable connection can checkpoint the WAL.
  await copyLibrary(file, backup);
  for (const library of [file, backup]) {
    const db = sqliteStore(library);
    try {
      assert.equal(db.workspace('w').project.entries[0].code, 'saved 50');
      assert.equal(db.messages('w')[0].message, 'received');
    } finally { db.close(); }
  }
});

test('back up an open WAL database and switch to an independent copy', async t => {
  const store = fixture(t);
  const db = sqliteStore(store.current());
  const original = store.active();
  const backup = path.join(store.root, 'snapshot.backup');
  try {
    db.createUser({ _id: 'one', email: 'one@example.com', passwordHash: 'example' });
    db.createWorkspace({ _id: 'w', name: 'Example', tenantId: 'one', code: '1' });
    const save = (revision, code) => {
      const w = db.workspace('w');
      const { project } = editProject(readProject(w), { action: 'save', id: 'main', revision, code });
      assert.ok(db.saveProject('w', w.project, project));
    };
    save(0, '2');
    db.insertMessage({ _id: 'm', workspaceId: 'w', sender: 'one', message: 'Hello', timestamp: '2026' });
    await copyLibrary(store.current(), backup);
    save(1, '3');
    await assert.rejects(copyLibrary(store.current(), backup), { code: 'EEXIST' });
  } finally { db.close(); }
  const name = await store.importCopy(backup);
  assert.equal(store.active(), original);
  assert.throws(() => store.select('../snapshot.backup'));
  store.select(name);
  const restored = sqliteStore(libraries(store.root).current());
  try {
    assert.equal(restored.workspace('w').project.entries[0].code, '2');
    assert.equal(restored.messages('w')[0].message, 'Hello');
  } finally { restored.close(); }
  store.select(original);
  const source = sqliteStore(store.current());
  try { assert.equal(source.workspace('w').project.entries[0].code, '3'); } finally { source.close(); }
});

test('legacy library import preserves membership, chat, layout, empty text and revisions', async t => {
  const store = fixture(t);
  const old = sqliteStore(store.current());
  for (const id of ['a', 'b']) old.createUser({ _id: id, email: id, passwordHash: 'example' });
  old.createWorkspace({ _id: 'w', name: 'Lab', tenantId: 'a', code: '' });
  old.addMember('w', 'b');
  old.move('w', 'chat', { x: 22, y: -3 });
  old.insertMessage({ _id: 'm', workspaceId: 'w', sender: 'a', message: 'Hi', timestamp: '2026' });
  old.close();
  const raw = new DatabaseSync(store.current());
  raw.exec('DROP TABLE workspace_home; ALTER TABLE workspaces DROP COLUMN project; UPDATE workspaces SET revision=8');
  raw.close();
  const copy = await store.importCopy(store.current());
  store.select(copy);
  for (let i = 0; i < 2; i++) {
    const db = sqliteStore(store.current());
    try {
      const w = db.workspace('w');
      assert.equal(w.tenantId, 'a');
      assert.deepEqual(w.members, ['b']);
      assert.equal(db.messages('w')[0].message, 'Hi');
      assert.deepEqual(w.layout.chat, { x: 22, y: -3 });
      assert.deepEqual(readProject(w).entries[0], { id: 'main', path: 'main.js', code: '', revision: 8, folder: false });
    } finally { db.close(); }
  }
  assert.equal(fs.readdirSync(store.root).filter(n => n.endsWith('.pre-project.sqlite')).length, 1);
  assert.equal(store.list().length, 2);
});

test('malformed tile coordinates are rejected before an imported copy becomes available', async t => {
  const store = fixture(t);
  const file = path.join(store.root, 'broken.db');
  const db = sqliteStore(file);
  db.createUser({ _id: 'one', email: 'one@example.org', passwordHash: 'example' });
  db.createWorkspace({ _id: 'w', tenantId: 'one', name: 'Sample', code: '1' });
  db.move('w', 'chat', { x: 'unavailable', y: 0 });
  db.close();
  await assert.rejects(store.importCopy(file), /workspace layout/);
  assert.deepEqual(store.list(), []);
});

test('invalid databases never replace the active library', async t => {
  const store = fixture(t);
  const foreign = path.join(store.root, 'other.db');
  new DatabaseSync(foreign).close();
  await assert.rejects(store.importCopy(foreign), /compatible version/);
  fs.writeFileSync(foreign, 'bad data');
  await assert.rejects(store.importCopy(foreign));
  assert.deepEqual(store.list(), []);
});

test('desktop access is bound to the local app session, including socket handshakes', async t => {
  const hub = createHub({ db: sqliteStore(':memory:'), desktopKey: 'test-key' });
  t.after(() => hub.close());
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  const url = 'http://127.0.0.1:' + hub.server.address().port;
  const cookie = 'synvoraDesktop=test-key';
  assert.equal((await fetch(url + '/api/health')).status, 403);
  assert.equal((await fetch(url + '/socket.io/?EIO=4&transport=polling')).status, 403);
  assert.equal((await fetch(url + '/api/health', { headers: { cookie, origin: 'http://localhost:5173' } })).status, 403);
  const enter = async () => (await fetch(url + '/api/personal', { method: 'POST', headers: { cookie } })).json();
  const user = await enter();
  assert.ok(user.id);
  assert.deepEqual(await enter(), user);
});

test('library backup keeps old database blocks and rejects an incomplete snapshot', async t => {
  const library = fixture(t);
  const file = library.current();
  const store = sqliteStore(file);
  const { sql } = require('../../backend/runner');
  const { versionHistory } = require('../../backend/history');
  const workspace = 'db-test';
  const database = { file, workspace };
  const socket = { connected: true, data: { user: { email: 'owner@example.org' } } };
  try {
    store.createUser({ _id: 'owner', email: socket.data.user.email, passwordHash: 'test' });
    store.createWorkspace({ _id: workspace, tenantId: 'owner', name: 'Bookshop', code: '' });
    const history = versionHistory(store, workspace);
    for (const source of ['CREATE TABLE items(id); INSERT INTO items VALUES(1)', 'INSERT INTO items VALUES(2)']) {
      const result = await sql(source, null, { database });
      assert.ok(result.image, result.output);
      const before = store.workspace(workspace);
      const project = readProject(before);
      assert.ok(await history.commit(socket, before, { ...project, seq: project.seq + 1, databaseRef: result.image }, 'database'));
      database.ref = result.image;
    }
    const backup = path.join(library.root, 'tested.sqlite');
    await copyLibrary(file, backup);
    const restored = await sql('SELECT COUNT(*) FROM items', null, { database: { ...database, file: backup } });
    assert.deepEqual(restored.tables[0].rows, [['2']]);
    const broken = new DatabaseSync(backup);
    try {
      broken.prepare('DELETE FROM engine_blocks WHERE id IN (SELECT value FROM engine_versions,json_each(blocks) WHERE engine_versions.id IS NOT ?)').run(database.ref.id);
    } finally { broken.close(); }
    await assert.rejects(copyLibrary(backup, path.join(library.root, 'bad.sqlite')), /Incomplete project database/);
    assert.equal(fs.existsSync(path.join(library.root, 'bad.sqlite')), false);
  } finally { store.close(); }
});

test('backup preserves per-profile home settings without changing shared workspace data', async t => {
  const store = fixture(t);
  const db = sqliteStore(store.current());
  for (const id of ['a','b']) db.createUser({_id:id,email:id,passwordHash:'example'});
  db.createWorkspace({_id:'lab',tenantId:'a',name:'Lab',code:'42'});
  db.addMember('lab','b');
  db.home('a','lab','pinned',true);
  db.home('a','lab','opened',1234);
  db.home('b','lab','archived',true);
  db.close();
  const copy = await store.importCopy(store.current());
  store.select(copy);
  const restored = sqliteStore(store.current());
  try {
    const [a] = restored.list('a'), [b] = restored.list('b');
    assert.equal(a.opened,1234);
    assert.ok(a.pinned && !a.archived);
    assert.ok(!b.pinned && b.archived);
    assert.equal(restored.workspace('lab').code,'42');
    restored.home('b','lab','archived',false);
    assert.ok(!restored.list('b')[0].archived);
  } finally { restored.close(); }
});
