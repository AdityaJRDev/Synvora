// Inspect an already staged release without changing files, tags or GitHub.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { reviewFiles } = require('./release.cjs');

const jobs = ['local', 'optional-services', 'windows-desktop', 'windows-standard-user'];
const repo = 'AdityaJRDev/Synvora';

async function checkAsset(dir, name, expected) {
  const file = path.join(dir, name);
  const hash = createHash('sha256');
  let first = true;
  for await (const chunk of fs.createReadStream(file)) {
    if (first && name.endsWith('.exe') && (chunk.length < 2 || chunk.readUInt16LE(0) !== 0x5a4d)) {
      throw new Error('Expected a Windows executable in ' + name);
    }
    first = false;
    hash.update(chunk);
  }
  if (first) throw new Error('Empty asset ' + name);
  const digest = hash.digest('hex');
  const sidecar = fs.readFileSync(file + '.sha256', 'utf8').replace(/\r\n$/, '\n');
  if (sidecar !== digest + '  ' + name + '\n') throw new Error('Incorrect checksum for ' + name);
  if (expected && digest !== expected) throw new Error(name + ' differs from the tagged source');
  return digest;
}

async function verifyFiles(root, version) {
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version)) throw new Error('Invalid version');
  const git = (...args) => execFileSync('git', args, {
    cwd: root, windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  const top = git('rev-parse', '--show-toplevel').toString().trim();
  if (path.relative(top, root)) throw new Error('Run from the tagged repository checkout');
  const tag = 'v' + version;
  const sha = git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}').toString().trim();
  const read = file => JSON.parse(git('show', sha + ':' + file));
  for (const prefix of ['', 'backend/', 'frontend/', 'relay/']) {
    const lock = read(prefix + 'package-lock.json');
    if (read(prefix + 'package.json').version !== version || lock.version !== version ||
        lock.packages?.['']?.version !== version) {
      throw new Error('Version mismatch at ' + tag + ' in ' + (prefix || 'root'));
    }
  }
  const files = git('ls-tree', '-rz', '--name-only', sha).toString().split('\0').filter(Boolean);
  reviewFiles(files);
  const dir = path.join(root, 'release', tag);
  const archive = git('archive', '--format=zip', '--prefix=Synvora-' + version + '/', sha);
  const source = await checkAsset(dir, 'Synvora-' + version + '-source.zip',
    createHash('sha256').update(archive).digest('hex'));
  const installer = await checkAsset(dir, 'Synvora-Setup-' + version + '-x64.exe');
  return { tag, sha, source, installer };
}

async function github(endpoint) {
  const res = await fetch('https://api.github.com/repos/' + repo + '/' + endpoint, {
    headers: { 'User-Agent': 'Synvora-release-check', Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(20000), redirect: 'error',
  });
  if (!res.ok) throw new Error('GitHub returned HTTP ' + res.status + ' for ' + endpoint);
  return res.json();
}

async function verifyActions({ tag, sha }, get = github) {
  const remote = await get('commits/' + tag);
  if (remote.sha !== sha) throw new Error('The GitHub tag differs from the local tag');
  const { workflow_runs: runs } = await get('actions/workflows/verify.yml/runs?event=push&head_sha=' + sha);
  const results = [];
  for (const branch of ['main', tag]) {
    const run = runs.filter(r => r.head_sha === sha && r.head_branch === branch && r.event === 'push')
      .sort((a, b) => b.id - a.id)[0];
    if (!run) throw new Error('Missing push workflow for ' + branch + ' at ' + sha);
    if (run.status !== 'completed' || run.conclusion !== 'success') {
      throw new Error(branch + ' workflow ' + (run.conclusion || run.status) + ' ' + run.html_url);
    }
    const response = await get('actions/runs/' + run.id + '/jobs?filter=latest&per_page=100');
    for (const name of jobs) {
      const matches = response.jobs.filter(j => j.name === name);
      if (matches.length !== 1 || matches[0].head_sha !== sha ||
          matches[0].status !== 'completed' || matches[0].conclusion !== 'success') {
        throw new Error(branch + ' did not pass ' + name + ' at ' + sha);
      }
    }
    results.push({ branch, url: run.html_url });
  }
  return results;
}

async function main(args) {
  if (args.length && (args.length !== 1 || args[0] !== '--github')) {
    throw new Error('Usage: npm run release:verify [-- --github]');
  }
  const result = await verifyFiles(path.resolve(__dirname, '..'), require('../package.json').version);
  console.log(result.tag, result.sha);
  console.log('Tagged source and checksum match', result.source);
  console.log('Installer matches local checksum', result.installer);
  if (args.includes('--github')) {
    for (const { branch, url } of await verifyActions(result)) console.log(branch, '4/4 passed', url);
  } else console.log('GitHub checks skipped. Add -- --github to verify both push workflows.');
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
module.exports = { checkAsset, verifyFiles, verifyActions };
