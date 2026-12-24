// Child fixture for library.test.cjs. Keep the final transaction open until
// the parent interrupts this process. Never open an existing database.
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const { sqliteStore } = require('../../backend/config/db');
const { editProject, readProject } = require('../../backend/project');

const file = process.argv[2];
assert.ok(process.send);
fs.closeSync(fs.openSync(file, 'wx'));
const db = sqliteStore(file);
db.createUser({ _id: 'owner', email: 'test@example.org', passwordHash: 'fixture' });
db.createWorkspace({ _id: 'w', tenantId: 'owner', name: 'Recovery', code: 'initial' });
for (let revision = 0; revision < 50; revision++) {
  const workspace = db.workspace('w');
  const { project } = editProject(readProject(workspace), {
    action: 'save', id: 'main', revision, code: 'saved ' + (revision + 1),
  });
  assert.ok(db.saveProject('w', workspace.project, project));
}
db.insertMessage({ _id: 'm', workspaceId: 'w', sender: 'owner', message: 'received', timestamp: new Date().toISOString() });
const writer = new DatabaseSync(file);
writer.exec('BEGIN IMMEDIATE; UPDATE workspaces SET project = NULL; DELETE FROM messages;');
process.send('transaction open');
setTimeout(() => process.exit(1), 15000);
