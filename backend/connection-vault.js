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
  // The dashboard only needs non-secret metadata. Cache this allowlist, never
  // the decrypted password or individual row values of inactive profiles.
  const summaries = new Map();
  function summary(profile) {
    return (profile?.links || []).map(link => ({
      linkId:link.id, table:link.table, engine:link.engine, interval:link.interval,
      source:link.source.schema + '.' + link.source.name, twoWay:link.twoWay,
      count:link.count, updated:link.updated, autoStart:!!link.autoStart,
      message:link.blocked ? link.blockedReason : undefined,
      state:link.blocked ? 'blocked' : link.paused ? 'paused' : 'idle',
    }));
  }
  function scope(owner, workspace, engine) {
    const id = JSON.stringify([owner, workspace, engine]);
    const aad = Buffer.from(JSON.stringify(['synvora-1', require('node:path').resolve(library), id]));
    return {
      links() {
        if (!summaries.has(id)) summaries.set(id, summary(this.load()));
        return summaries.get(id);
      },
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
        summaries.set(id, summary(profile));
      },
      remove() { db.prepare('DELETE FROM profiles WHERE scope=?').run(id); summaries.delete(id); },
    };
  }
  function directory(owner, workspaces) {
    const stored = new Set(db.prepare('SELECT scope FROM profiles').all().map(row => row.scope));
    const entries = [];
    for (const w of workspaces) {
      if (w.tenantId !== owner) continue;
      for (const engine of ['mysql','postgres']) {
        if (!stored.has(JSON.stringify([owner, w._id, engine]))) continue;
        try {
          for (const link of scope(owner, w._id, engine).links())
            entries.push({ workspace:w._id, name:w.name, ...link });
        } catch {
          entries.push({ workspace:w._id, name:w.name, engine, state:'locked' });
        }
      }
    }
    return entries;
  }
  return { scope, directory, close() { key.fill(0); db.close(); } };
}
module.exports = { openVault };
