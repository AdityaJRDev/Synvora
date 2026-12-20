const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, unlinkSync, rmdirSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { sqliteStore } = require('../config/db');
const { versionHistory, checkHistory } = require('../history');
const { readProject, editProject } = require('../project');
const { coediting } = require('../coedit');

function setup(t) {
  const folder = mkdtempSync(join(tmpdir(), 'synvora-history-'));
  const file = join(folder, 'library.sqlite');
  let db = sqliteStore(file);
  t.after(() => { db.close(); unlinkSync(file); rmdirSync(folder); });
  db.createUser({ _id: 'me', email: 'me@example.org', passwordHash: 'test' });
  db.createWorkspace({ _id: 'w', tenantId: 'me', name: 'Demo', code: 'first' });
  const owner = { connected: true, data: { owner: true, user: { id: 'me', email: 'me@example.org' } }, emit() {} };
  const clients = new Set([owner]);
  let history = versionHistory(db, 'w');
  let editing = coediting(db, 'w', clients, history);
  const current = () => readProject(db.workspace('w'));
  const manage = (action, body = {}) => history.manage(owner, { action, seq: current().seq, ...body }, clients, editing);
  async function edit(op) {
    const w = db.workspace('w');
    const data = readProject(w);
    const result = editProject(data, { seq: data.seq, id: 'main', revision: data.entries[0].revision, ...op }, true);
    assert.ok(await history.commit(owner, w, result.project, op.action));
    return result;
  }
  return {
    current, manage, edit, versions: () => db.versions('w'),
    sync: request => editing.sync(owner, request),
    reopen() {
      db.close();
      db = sqliteStore(file);
      history = versionHistory(db, 'w');
      editing = coediting(db, 'w', clients, history);
    },
  };
}

test('full tree restore survives restart, advances revisions, blocks stale changes and provides a safety copy', async t => {
  const { current, manage, edit, reopen, sync, versions } = setup(t);
  await edit({ action: 'create', path: 'src', folder: true });
  const { created } = await edit({ action: 'create', path: 'src/demo.js', code: 'extra' });
  const { versions: list } = await manage('create', { label: 'Good build' });
  const version = list[0].id;
  await edit({ action: 'save', code: 'second' });
  await edit({ action: 'archive', id: created });
  const before = current();
  reopen();
  assert.match((await manage('restore', { version, seq: 2 })).error, /changed/);
  assert.deepEqual(current(), before);
  const result = await manage('restore', { version });
  assert.equal(result.project.entries[0].code, 'first');
  assert.equal(result.project.entries[2].archive, undefined);
  assert.ok(result.project.entries[0].revision > before.entries[0].revision);
  const attempt = await sync({ fileId: 'main', version: 1, client: randomUUID(), changes: [[6, [0, 'offline']]] });
  assert.match(attempt.error, /history/);
  assert.equal(current().entries[0].code, 'first');
  assert.equal(versions()[0].kind, 'safety');
  assert.deepEqual((await manage('inspect', { version: versions()[0].id })).snapshot, before);
  await manage('restore', { version: versions()[0].id });
  assert.equal(current().entries[0].code, 'second');
  assert.equal(current().entries[2].archive, before.entries[2].archive);
  checkHistory(versions());
  assert.throws(() => checkHistory([{ ...versions()[0], data: 'broken' }]));
});

test('automatic history is bounded and never evicts named checkpoints', async t => {
  const { manage, edit, versions } = setup(t);
  for (let n = 0; n < 10; n++) await manage('create', { label: 'Keep ' + n });
  assert.match((await manage('create', { label: 'Overflow' })).error, /full/);
  for (let n = 0; n < 24; n++) await edit({ action: 'save', code: String(n) });
  assert.equal(versions().length, 30);
  assert.equal(versions().filter(v => v.kind === 'checkpoint').length, 10);
  const version = versions().at(-1).id;
  await manage('delete', { version });
  assert.equal(versions().length, 29);
  assert.ok((await manage('inspect', { version })).error);
});

test('co-edits share a history entry and purging removes snapshots containing the item', async t => {
  const { manage, edit, current, sync, versions } = setup(t);
  const client = randomUUID();
  for (let version = 0; version < 5; version++) {
    const result = await sync({ fileId: 'main', client, version, changes: [[5 + version, [0, '!']]] });
    assert.equal(result.revision, version + 1);
  }
  await sync({ client, exit: true });
  assert.equal(versions().length, 1);
  const { created } = await edit({ action: 'create', path: 'test.txt', code: 'temporary' });
  const { versions: named } = await manage('create', { label: 'Temporary' });
  await edit({ action: 'archive', id: created });
  await edit({ action: 'purge', id: created });
  assert.equal(current().entries.length, 1);
  assert.equal(versions().length, 2);
  assert.ok((await manage('inspect', { version: named[0].id })).error);
});
