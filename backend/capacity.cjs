// Opt-in storage boundary test. Allow at least 4 GiB of free temporary space.
const { sql } = require('./runner');
const { capacity } = require('./pages');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

async function capacityTest() {
  const { bsize, bavail } = fs.statfsSync(os.tmpdir());
  assert.ok(bsize * bavail > 4 * capacity, 'Allow 4 GiB of free temporary space.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'synvora-capacity-'));
  const database = { file: path.join(dir, 'library.sqlite'), workspace: 'capacity' };
  const run = source => sql(source, null, { database });
  try {
    const start = Date.now();
    const create = await run('CREATE TABLE records (id INTEGER PRIMARY KEY, data BLOB)');
    assert.ok(create.image, create.output);
    database.ref = create.image;
    let count = 0;
    for (const batch of [256, 32, 4, 1]) {
      for (;;) {
        const result = await run('WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<' +
          batch + ') INSERT INTO records(data) SELECT zeroblob(65536) FROM n');
        if (!result.ok) {
          assert.match(result.output, /full/i);
          break;
        }
        assert.ok(result.image.bytes > database.ref.bytes && result.image.bytes <= capacity);
        database.ref = result.image;
        count += batch;
        if (count % 4096 === 0) console.log('Stored', count, 'records.');
      }
    }
    const check = await run('SELECT max(id),length(data) FROM records');
    assert.equal(check.ok, true, check.output);
    assert.deepEqual(check.tables[0].rows[0], [String(count), '65536']);
    assert.ok(capacity - database.ref.bytes < 131072);
    console.log({ count, bytes: database.ref.bytes, remaining: capacity - database.ref.bytes, ms: Date.now() - start });
  } finally { fs.rmSync(dir, { force: true, recursive: true, maxRetries: 5 }); }
}

capacityTest().catch(error => { console.error(error); process.exitCode = 1; });
