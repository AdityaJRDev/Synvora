const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { record, required, verify } = require('../installation.cjs');
const { version } = require('../../package.json');

test('desktop, hub and browser manifests and locks agree on the release version', () => {
  for (const dir of ['.', 'backend', 'frontend']) {
    const root = path.resolve(__dirname, '../..', dir);
    const lock = require(path.join(root, 'package-lock.json'));
    assert.equal(require(path.join(root, 'package.json')).version, version, dir);
    assert.equal(lock.version, version, dir);
    assert.equal(lock.packages[''].version, version, dir);
  }
});

test('packaging and startup reject missing assets, stale versions and damaged files', async t => {
  const resources = await fs.mkdtemp(path.join(os.tmpdir(), 'synvora-setup-'));
  t.after(() => fs.rm(resources, { recursive: true, force: true }));
  async function write(file, body) {
    const target = path.join(resources, 'hub', file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, body);
  }
  for (const file of required) await write(file, '{}');
  await write('backend/package.json', JSON.stringify({ version }));
  await write('frontend/dist/index.html', '<script src="/assets/index-build.js"></script>');
  await write('frontend/dist/assets/site.css', 'body{}');
  await assert.rejects(record(resources, version), /Missing build asset/);
  await write('frontend/dist/assets/index-build.js', 'start()');
  await record(resources, version);
  assert.equal(await verify(resources, version), required.length + 2);
  await assert.rejects(verify(resources, 'previous'), /does not match/);
  await write('backend/runner.js', 'incomplete');
  await assert.rejects(verify(resources, version), /File mismatch/);
  await write('backend/runner.js', '{}');
  await fs.unlink(path.join(resources, 'hub/frontend/dist/assets/index-build.js'));
  await assert.rejects(verify(resources, version), /Installation check failed/);
})
