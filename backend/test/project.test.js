const { test } = require('node:test');
const assert = require('node:assert/strict');
const { importProject, editProject, ProjectError } = require('../project');

const text = path => ({ path, code: '', folder: false });
const load = entries => importProject({ version: 1, entries });

test('reject unsafe, ambiguous, incomplete and oversized imports', () => {
  for (const path of ['../evil.js', '/root.js', 'a\\b.js', 'CON.txt', 'C:/main.js', 'missing/a.js',
    '.env', '.env.js', 'bad.exe', 'foo.js.', 'a\0.js', 'NUL.js']) {
    assert.throws(() => load([text('main.js'), text(path)]), ProjectError);
  }
  assert.throws(() => load([text('x.js'), text('X.js')]), ProjectError);
  assert.throws(() => load([{ ...text('x.js'), code: 'a'.repeat(64001) }]), ProjectError);
  assert.throws(() => load(Array.from({ length: 9 }, (_, i) => ({ ...text(i + '.js'), code: 'a'.repeat(64000) }))), ProjectError);
});

test('move and archive subtrees atomically with stable identities and collision checks', () => {
  let p = load([text('main.js'), { path: 'lib', folder: true }, text('lib/a.js')]);
  const id = p.entries[1].id;
  const file = p.entries[2].id;
  function edit(action, path) { p = editProject(p, { id, seq: p.seq, action, path }, true).project; }
  assert.throws(() => edit('move', 'lib/sub'), ProjectError);
  edit('move', 'src');
  assert.equal(p.entries[2].path, 'src/a.js');
  edit('archive');
  assert.throws(() => editProject(p, { id: p.entries[0].id, action: 'archive', seq: p.seq }), ProjectError);
  const duplicate = editProject(p, { action: 'create', path: 'src', folder: true, seq: p.seq }).project;
  assert.throws(() => editProject(duplicate, { action: 'restore', id, seq: duplicate.seq }), ProjectError);
  edit('restore');
  assert.equal(p.entries[2].id, file);
  assert.ok(!p.entries[2].archive);
  edit('archive');
  edit('purge');
  assert.equal(p.entries.length, 1);
});
