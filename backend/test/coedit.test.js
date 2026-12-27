const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { EditorState, ChangeSet } = require('@codemirror/state');
const { collab, getSyncedVersion, receiveUpdates, sendableUpdates } = require('@codemirror/collab');
const { coediting } = require('../coedit');
const { sqliteStore } = require('../config/db');
const { readProject } = require('../project');

function setup(t) {
  const db = sqliteStore(':memory:');
  t.after(() => db.close());
  db.createUser({ _id: 'test', email: 'team@example.org', passwordHash: 'test' });
  db.createWorkspace({ _id: 'room', tenantId: 'test', name: 'Example', code: 'Hello 🌱' });
  const clients = new Set();
  const service = coediting(db, 'room', clients);
  const file = () => readProject(db.workspace('room')).entries[0];
  function editor(id) {
    const socket = { connected: true, data: { user: { id, email: id } }, emit() {} };
    clients.add(socket);
    const client = randomUUID();
    let state = EditorState.create({ doc: file().code,
      extensions: [collab({ clientID: id + ':' + client, startVersion: file().revision })] });
    return {
      type(insert, from = 5, to = from) {
        state = state.update({ changes: { from, to, insert } }).state;
      },
      sync(extra = {}) {
        return service.sync(socket, { client, fileId: 'main', version: getSyncedVersion(state),
          changes: sendableUpdates(state).map(u => u.changes.toJSON()), ...extra });
      },
      accept(result) {
        assert.equal(result.error, undefined);
        const steps = result.updates.slice(getSyncedVersion(state) - result.from);
        state = receiveUpdates(state, steps.map(u => ({ ...u, changes: ChangeSet.fromJSON(u.changes) }))).state;
      },
      text: () => state.doc.toString(),
    };
  }
  return { editor, file, service };
}

for (const order of ['AB', 'BA']) test('same-position inserts converge after offline edits in order ' + order, async t => {
  const { editor, file } = setup(t);
  const a = editor('A'), b = editor('B');
  a.type('A');
  a.type('!', 6);
  b.type('B');
  const [first, second] = order === 'AB' ? [a, b] : [b, a];
  await first.sync(); // Drop this reply and retry from the original base.
  second.accept(await second.sync());
  first.accept(await first.sync());
  second.accept(await second.sync());
  assert.equal(file().revision, 3);
  assert.equal(first.text(), second.text());
  assert.equal(first.text(), file().code);
  assert.match(file().code, /^Hello(A!B|BA!) 🌱$/);
});

test('returning writers inspect competing changes before committing, and an old resolution is rejected', async t => {
  const { editor, file } = setup(t);
  const a = editor('A'), b = editor('B');
  a.type('Hello team', 0, 5);
  b.type('Welcome', 0, 5);
  a.accept(await a.sync({ recovering: true }));
  const pending = await b.sync({ recovering: true });
  assert.equal(pending.updates.length, 1);
  assert.equal(file().revision, 1);
  assert.equal(file().code, 'Hello team 🌱');
  assert.equal(b.text(), 'Welcome 🌱');
  assert.match((await b.sync({ resolution: true })).error, /latest version/);
  assert.equal(file().revision, 1);
  const c = editor('C');
  c.type('Welcome team', 0, 10);
  c.accept(await c.sync({ resolution: true }));
  assert.equal(file().code, 'Welcome team 🌱');
  assert.equal(file().revision, 2);
  assert.equal((await c.sync({ resolution: true })).error, 'Invalid edit. Keep your changes as a draft.');
});

test('a lost acknowledgement during offline recovery is never applied twice', async t => {
  const { editor, file } = setup(t);
  const a = editor('A');
  a.type('!');
  await a.sync({ recovering: true });
  a.accept(await a.sync({ recovering: true }));
  assert.equal(file().code, 'Hello! 🌱');
  assert.equal(a.text(), file().code);
  assert.equal(file().revision, 1);
});

test('concurrent deletion and insertion keep both intents and survive lost responses', async t => {
  const { editor, file } = setup(t);
  const a = editor('A'), b = editor('B');
  a.type('', 0, 5);
  b.type('friend');
  a.accept(await a.sync());
  b.accept(await b.sync());
  a.accept(await a.sync());
  assert.equal(a.text(), 'friend 🌱');
  assert.equal(a.text(), b.text());
  assert.equal(a.text(), file().code);
});

test('five writers converge through repeated concurrent batches, retries and a late join', async t => {
  const { editor, file } = setup(t);
  const writers = Array.from('ABCD', editor);
  for (let round = 0; round < 20; round++) {
    if (round === 4) writers.push(editor('E'));
    for (const [index, writer] of writers.entries()) {
      writer.type(String(index));
      writer.type('x', 6);
    }
    writers.push(writers.shift());
    for (const writer of writers) await writer.sync();
    for (const writer of writers) writer.accept(await writer.sync());
    for (const writer of writers) assert.equal(writer.text(), file().code);
  }
  assert.equal(file().revision, 192);
  assert.equal(file().code.length, 'Hello 🌱'.length + 192);
});

test('a dropped connection beyond the log limit keeps unmerged text on the writer', async t => {
  const { editor, file } = setup(t);
  const writer = editor('A'), delayed = editor('B');
  delayed.type('offline');
  for (let round = 0; round < 9; round++) {
    for (let step = 0; step < 60; step++) writer.type('x');
    writer.accept(await writer.sync());
  }
  assert.equal(file().revision, 540);
  assert.match((await delayed.sync()).error, /history/);
  assert.equal(delayed.text(), 'Hellooffline 🌱');
  assert.equal(file().code, writer.text());
});

test('malformed steps, invalid versions and missing history cannot overwrite a file', async t => {
  const { editor, file, service } = setup(t);
  const a = editor('A'), b = editor('B');
  for (const changes of [[[-1]], [[90000]], [[[0, '\0'], 8]], [[[0, 'x'.repeat(64001)], 8]], [[8, [-1]]]])
    assert.ok((await a.sync({ changes })).error);
  assert.ok((await a.sync({ version: 1 })).error);
  assert.equal(file().revision, 0);
  a.type('!');
  a.accept(await a.sync());
  service.forget('main');
  b.type('x');
  assert.match((await b.sync()).error, /history/);
  assert.equal(file().code, 'Hello! 🌱');
  assert.equal(b.text(), 'Hellox 🌱');
});
