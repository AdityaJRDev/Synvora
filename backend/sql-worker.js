const { parentPort, workerData } = require('node:worker_threads');
const { openDatabase, execute, snapshot, inspect, editRow, importCsv, mirror } = require('./database');

async function run({ source, action, database, table, offset, column, change, text, allText, upload, page, params }) {
  const db = await openDatabase(database);
  try {
    if (action === 'read-mirror') return mirror(db, table, page);
    if (action === 'inspect') return { ok: true, view: inspect(db, table, offset, column) };
    if (action === 'portable') return { ok: true, portable: db.portable() };
    if (action === 'migrate') return { ok: true, image: snapshot(db, database) };
    if (action === 'edit') {
      editRow(db, table, change);
      return { ok: true, image: snapshot(db, database) };
    }
    const result = ['import','copy-page','copy-table'].includes(action)
      ? { ok: true, imported: importCsv(db, { table, text, allText, upload, page }) }
      : execute(db, source, params, false);
    if (result.ok && database !== undefined) result.image = snapshot(db, database);
    return result;
  } finally { db.close(); }
}

run(workerData).then(result => parentPort.postMessage(result), error =>
  parentPort.postMessage({ ok: false, output: String(error.message || error).slice(0, 500) }));
