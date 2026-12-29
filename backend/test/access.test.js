const { test } = require('node:test');
const assert = require('node:assert/strict');
const { present, valid, permitted, rules } = require('../access');
const { target, session } = require('../postgres');
const { importProject } = require('../project');

const owner = { owner: true };
const member = { owner: false };
const guest = { role: 'editor' };
const viewer = { role: 'viewer' };
const policy = { member: 'read', editor: 'none', viewer: 'none', shareResults: false, allowCopies: false };
const project = { version: 1, seq: 9, entries: [], databaseRef: { id: 'internal', bytes: 8192 }, dbPolicy: policy };

test('role permissions separate browsing, project writes, copies and legacy data', () => {
  for (const action of ['edit', 'start', 'chunk', 'import', 'execute', 'portable']) {
    assert.ok(permitted(project, owner, action));
    for (const actor of [member, guest, viewer]) assert.ok(!permitted(project, actor, action));
  }
  assert.equal(permitted(project, member, 'inspect'), true);
  assert.equal(permitted(project, guest, 'inspect'), false);
  assert.equal(present(project, guest).databaseRef, undefined);
  assert.equal(present(project, guest).dbPolicy, undefined);
  assert.equal(present(project, owner).dbPolicy, policy);
  assert.equal(present({ entries: [], database: 'legacy' }, viewer).database, undefined);
  const shared = { ...project, dbPolicy: { ...policy, allowCopies: true } };
  assert.equal(permitted(shared, member, 'portable'), true);
  assert.equal(permitted(shared, viewer, 'portable'), false);
  assert.equal(valid({ ...policy, viewer: 'edit' }), false);
  assert.equal(valid({ ...policy, shareResults: 'false' }), false);
  assert.equal(rules({ dbPolicy: null }).editor, 'none');
  assert.equal(rules({}).editor, 'edit');
  assert.equal(rules({}).viewer, 'read');
});

test('project imports cannot install access settings or reuse another database reference', () => {
  const imported = importProject({ ...project, entries: [{ path: 'query.sql', folder: false, code: 'SELECT 1' }] });
  assert.equal(imported.databaseRef, undefined);
  assert.equal(imported.dbPolicy, undefined);
});

test('browser PostgreSQL access is bound to the enabled workspace and host endpoint', async () => {
  assert.equal(target('work', false, {}), null);
  const env = { SYNVORA_PG_WORKSPACE: 'work', SYNVORA_PG_HOST: 'db.example.org', SYNVORA_PG_PORT: '6543' };
  assert.equal(target('other', false, env), null);
  assert.deepEqual(target('work', false, env), { host: 'db.example.org', port: 6543, tls: true });
  assert.deepEqual(target('work', true, {}), { host: '127.0.0.1', port: 5432, tls: false });
  for (const host of ['postgres://u:p@host', '/tmp/socket', 'example.org:5544', 'example.org?ssl=false'])
    assert.equal(target('work', false, { ...env, SYNVORA_PG_HOST: host }), null);
  const disabled = session('other', false, env);
  assert.match((await disabled.request({ action: 'connect', user: 'u', password: 'p', database: 'd' })).error, /not enabled/);
  assert.equal(disabled.page('test'), undefined);
  const enabled = session('work', true, {});
  assert.match((await enabled.request({ action: 'connect', password: '', user: 'u', database: 'db' })).error, /password/);
  assert.match((await enabled.request({ action: 'browse', table: 'unlisted' })).error, /expired/);
  enabled.close();
});
