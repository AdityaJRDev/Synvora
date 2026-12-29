const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { sql } = require('./runner');

async function benchmark(count) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'synvora-bench-'));
  const upload = path.join(dir, 'sales.csv');
  const database = { file: path.join(dir, 'library.sqlite'), workspace: 'bench' };
  try {
    fs.writeFileSync(upload, 'id,city,amount\n');
    let batch = '';
    for (let i = 1; i <= count; i++) {
      batch += i + ',Salem,' + i % 100 + '\n';
      if (i % 10000 === 0) { fs.appendFileSync(upload, batch); batch = ''; }
    }
    const start = performance.now();
    const saved = await sql('', null, { action: 'import', table: 'sales', database, upload });
    assert.equal(saved.imported, count, saved.output);
    database.ref = saved.image;
    const query = performance.now();
    const result = await sql('SELECT count(*),sum(amount) FROM sales', null, { database });
    assert.equal(result.ok, true, result.output);
    assert.deepEqual(result.tables[0].rows[0], [String(count), String(49.5 * count)]);
    const browse = performance.now();
    const page = await sql('', null, { action: 'inspect', database, offset: count - 25 });
    assert.equal(page.view?.rows.at(-1)[0], String(count), page.output);
    console.log({ count, bytes: saved.image.bytes, importMs: Math.round(query - start),
      aggregateMs: Math.round(browse - query), lastPageMs: Math.round(performance.now() - browse) });
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

(async () => { for (const n of [10000, 100000, 1000000]) await benchmark(n); })();
