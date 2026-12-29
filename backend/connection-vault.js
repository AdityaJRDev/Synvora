const { createCipheriv, createDecipheriv, randomBytes } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

// A separate file keeps login details and comparison baselines out of project
// history, exported workspaces and portable library backups.
function openVault(library, encoded) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) return null;
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) return null;
  const db = new DatabaseSync(library + '.synvora-links');
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1500;' +
      'CREATE TABLE IF NOT EXISTS profiles (scope TEXT PRIMARY KEY, data BLOB NOT NULL)');
  } catch (e) { db.close(); throw e; }
  function scope(owner, workspace, engine) {
    const id = JSON.stringify([owner, workspace, engine]);
    const aad = Buffer.from(JSON.stringify(['synvora-1', require('node:path').resolve(library), id]));
    return {
      load() {
        const row = db.prepare('SELECT data FROM profiles WHERE scope=?').get(id);
        if (!row) return null;
        const bytes = Buffer.from(row.data);
        const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0,12));
        cipher.setAAD(aad);
        cipher.setAuthTag(bytes.subarray(12,28));
        return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
      },
      save(profile) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(aad);
        const body = Buffer.concat([cipher.update(JSON.stringify(profile), 'utf8'), cipher.final()]);
        db.prepare('INSERT OR REPLACE INTO profiles(scope,data) VALUES(?,?)')
          .run(id, Buffer.concat([iv, cipher.getAuthTag(), body]));
      },
      remove() { db.prepare('DELETE FROM profiles WHERE scope=?').run(id); },
    };
  }
  return { scope, close() { key.fill(0); db.close(); } };
}
module.exports = { openVault };
