const { DatabaseSync } = require('node:sqlite');

// Separate from project JSON, checkpoints and exports. Never log payloads,
// credentials, SQL, row values, arbitrary error messages or client-supplied labels.
function log(file, workspace, actor, operation, outcome) {
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=1000;' +
      'CREATE TABLE IF NOT EXISTS database_audit(workspace TEXT, time INTEGER, actor TEXT, operation TEXT, outcome TEXT)');
    if (!operation) return db.prepare('SELECT time,actor,operation,outcome FROM database_audit WHERE workspace=? ORDER BY rowid DESC LIMIT 500').all(workspace);
    db.prepare('INSERT INTO database_audit VALUES(?,?,?,?,?)').run(workspace, Date.now(), actor, operation, outcome);
    db.prepare('DELETE FROM database_audit WHERE workspace=? AND rowid <= (SELECT rowid FROM database_audit ' +
      'WHERE workspace=? ORDER BY rowid DESC LIMIT 1 OFFSET 500)').run(workspace, workspace);
  } finally { db.close(); }
}
function describe(event, payload) {
  if (event === 'database-policy') return 'Access change';
  if (event === 'execute' && payload?.persistent) return 'Project script';
  if (event === 'history' && ['restore','restore-database'].includes(payload?.action)) return 'Restore';
  if (event === 'postgres' && ['connect','disconnect','forget','browse','insert','update','delete','query'].includes(payload?.action))
    return (payload.engine === 'mysql' ? 'MySQL ' : 'PostgreSQL ') + payload.action;
  if (event === 'database-sync' && ['start','stop','refresh','apply','review','pause','resume','configure'].includes(payload?.action))
    return 'Table sync ' + payload.action;
  if (event !== 'database') return;
  if (payload?.action === 'edit' && ['insert','update','delete'].includes(payload.change?.action))
    return 'Row ' + payload.change.action;
  if (['inspect','portable','query','import','copy-page','copy-table'].includes(payload?.action)) return 'Database ' + payload.action;
}
module.exports = { log, describe };
