const { DatabaseSync } = require('node:sqlite');

// Keep private recovery data separate from portable project libraries and their backups.
function openDrafts(filename, library) {
  const db = new DatabaseSync(filename);
  db.exec('CREATE TABLE IF NOT EXISTS recovery (library TEXT, account TEXT, slot TEXT, body TEXT NOT NULL, PRIMARY KEY(library,account,slot))');
  return {
    close: () => db.close(),
    access({ action, account, slot, body }) {
      if (typeof account !== 'string' || !/^[a-f0-9]{24}$/.test(account)) throw Error('Invalid account');
      if (action === 'list') return db.prepare('SELECT slot,body FROM recovery WHERE library=? AND account=?')
        .all(library, account);
      if (typeof slot !== 'string' || !/^[a-f0-9-]{36}:(main|[a-f0-9-]{36})$/.test(slot)) throw Error('Invalid slot');
      if (action === 'remove') {
        db.prepare('DELETE FROM recovery WHERE library=? AND account=? AND slot=?').run(library, account, slot);
      } else if (action === 'save' && typeof body === 'string' && body.length <= 500000) {
        db.prepare('INSERT OR REPLACE INTO recovery VALUES (?,?,?,?)').run(library, account, slot, body);
      } else throw Error('Invalid draft');
      return true;
    },
  };
}
module.exports = { openDrafts };
