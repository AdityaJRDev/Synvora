const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { checkAsset, verifyActions } = require('../../scripts/verify-release.cjs');

test('release verifier rejects changed bytes, wrong filenames and a freshly rehashed wrong source', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'synvora-staged-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const name = 'source.zip';
  const file = path.join(dir, name);
  const digest = createHash('sha256').update('tagged').digest('hex');
  await fs.writeFile(file, 'tagged');
  await assert.rejects(checkAsset(dir, name), { code: 'ENOENT' });
  await fs.writeFile(file + '.sha256', digest + '  other.zip\n');
  await assert.rejects(checkAsset(dir, name), /Incorrect checksum/);
  const sidecar = digest + '  ' + name + '\r\n';
  await fs.writeFile(file + '.sha256', sidecar);
  assert.equal(await checkAsset(dir, name, digest), digest);
  await assert.rejects(checkAsset(dir, name, '0'.repeat(64)), /differs from the tagged source/);
  await fs.writeFile(file, 'different');
  await assert.rejects(checkAsset(dir, name), /Incorrect checksum/);
  assert.equal(await fs.readFile(file + '.sha256', 'utf8'), sidecar);
  await fs.writeFile(path.join(dir, 'wrong.exe'), 'tagged');
  await fs.writeFile(path.join(dir, 'wrong.exe.sha256'), digest + '  wrong.exe\n');
  await assert.rejects(checkAsset(dir, 'wrong.exe'), /Windows executable/);
  await fs.writeFile(file, '');
  await assert.rejects(checkAsset(dir, name), /Empty asset/);
});

const release = { tag: 'v2.0.0', sha: 'a'.repeat(40) };
function setup() {
  const success = { status: 'completed', conclusion: 'success', head_sha: release.sha };
  const runs = ['main', release.tag].map((branch, id) =>
    ({ ...success, event: 'push', id, head_branch: branch, html_url: 'run-' + id }));
  const jobs = runs.map(() => ['local', 'optional-services', 'windows-desktop', 'windows-standard-user']
    .map(name => ({ ...success, name })));
  const remote = { sha: release.sha };
  const get = async endpoint => {
    if (endpoint === 'commits/' + release.tag) return remote;
    if (endpoint.startsWith('actions/workflows/verify.yml/runs?')) return { workflow_runs: runs };
    const match = /^actions\/runs\/(\d+)\/jobs\?filter=latest/.exec(endpoint);
    assert.ok(match, endpoint);
    return { jobs: jobs[Number(match[1])] };
  };
  return { get, runs, jobs, remote };
}

test('both main and tag must pass on the exact revision, even if an earlier run passed', async () => {
  const { get, runs, remote } = setup();
  assert.deepEqual(await verifyActions(release, get), [
    { branch: 'main', url: 'run-0' }, { branch: release.tag, url: 'run-1' },
  ]);
  runs.push({ ...runs[1], id: 22, status: 'in_progress', conclusion: null });
  await assert.rejects(verifyActions(release, get), /in_progress/);
  runs.pop();
  runs[1].event = 'pull_request';
  await assert.rejects(verifyActions(release, get), /Missing push/);
  runs[1].event = 'push';
  runs[1].head_sha = 'different';
  await assert.rejects(verifyActions(release, get), /Missing push/);
  remote.sha = 'different';
  await assert.rejects(verifyActions(release, get), /GitHub tag differs/);
});

test('a successful workflow cannot hide missing, duplicate, skipped or mismatched jobs', async () => {
  for (const change of [
    rows => rows.pop(),
    rows => rows.push(rows[3]),
    rows => { rows[3].conclusion = 'skipped'; },
    rows => { rows[3].head_sha = 'different'; },
    rows => { rows[3].status = 'queued'; },
  ]) {
    const { jobs, get } = setup();
    change(jobs[1]);
    await assert.rejects(verifyActions(release, get), /windows-standard-user/);
  }
});
