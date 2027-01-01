const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { record, required, verify } = require('../installation.cjs');
const { version } = require('../../package.json');
const { reviewFiles, saveOrMatch } = require('../../scripts/release.cjs');

test('release preparation rejects private paths and preserves existing artifacts', async t => {
  reviewFiles(['backend/.env.example', 'backend/config/db.js', 'relay/wrangler.toml', 'LICENSE']);
  for (const file of ['.env', 'frontend/.env.local', 'backend/data/users', 'backend/sample.sqlite-wal',
    'relay/.dev.vars', 'relay/.dev.vars.production', 'relay/.wrangler/state/cache',
    'draft.DB', 'private.key', 'desktop/.test-data/export.zip', 'frontend/node_modules/pkg/index.js']) {
    assert.throws(() => reviewFiles([file]), /excluded release path/);
  }
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'synvora-artifact-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'test.sha256');
  const bytes = Buffer.from('reviewed');
  saveOrMatch(file, bytes, true);
  saveOrMatch(file, bytes, false);
  assert.throws(() => saveOrMatch(file, Buffer.from('changed'), true), /Conflicting artifact/);
  assert.deepEqual(await fs.readFile(file), bytes);
});

test('desktop, hub, browser and relay manifests and locks agree on the release version', () => {
  for (const dir of ['.', 'backend', 'frontend', 'relay']) {
    const root = path.resolve(__dirname, '../..', dir);
    const lock = require(path.join(root, 'package-lock.json'));
    assert.equal(require(path.join(root, 'package.json')).version, version, dir);
    assert.equal(lock.version, version, dir);
    assert.equal(lock.packages[''].version, version, dir);
  }
});

test('the packaged backend cannot link back to the checkout and its release directory', () => {
  const { name } = require('../../package.json');
  const manifest = require('../../backend/package.json');
  const { packages } = require('../../backend/package-lock.json');
  assert.equal(manifest.dependencies[name], undefined);
  assert.equal(packages[''].dependencies[name], undefined);
  for (const [modulePath, entry] of Object.entries(packages)) {
    if (entry.link) assert.notEqual(path.resolve(__dirname, '../../backend', entry.resolved),
      path.resolve(__dirname, '../..'), modulePath + ' links to the workspace root');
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
  const build = path.join(resources, 'build');
  await assert.rejects(record(resources, version, build), /Missing build asset/);
  await write('frontend/dist/assets/index-build.js', 'start()');
  await fs.cp(path.join(resources, 'hub/frontend'), path.join(build, 'frontend'), { recursive: true });
  await fs.writeFile(path.join(build, 'frontend/dist/assets/Git-review.js'), 'review()');
  await assert.rejects(record(resources, version, build), /Packaged assets differ/);
  await write('frontend/dist/assets/Git-review.js', 'oldReview()');
  await assert.rejects(record(resources, version, build), /Stale packaged file/);
  await write('frontend/dist/assets/Git-review.js', 'review()');
  await record(resources, version, build);
  assert.equal(await verify(resources, version), required.length + 3);
  await write('frontend/dist/assets/leftover.js', 'old()');
  await assert.rejects(verify(resources, version), /Unlisted asset/);
  await fs.unlink(path.join(resources, 'hub/frontend/dist/assets/leftover.js'));
  await assert.rejects(verify(resources, 'previous'), /does not match/);
  await write('backend/runner.js', 'incomplete');
  await assert.rejects(verify(resources, version), /File mismatch/);
  await write('backend/runner.js', '{}');
  await fs.unlink(path.join(resources, 'hub/frontend/dist/assets/index-build.js'));
  await assert.rejects(verify(resources, version), /Installation check failed/);
})
