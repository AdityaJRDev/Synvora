// Local release preparation. Never tags, uploads, installs or executes an installer.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');

const root = path.join(__dirname, '..');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
function git(...args) {
  return execFileSync('git', args, { cwd: root, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
}

function reviewFiles(files) {
  for (const file of files) {
    const parts = file.toLowerCase().split('/');
    const name = parts.at(-1);
    if (parts.some(p => ['node_modules', '.test-data', '.wrangler', 'release', 'playwright-report', 'test-results'].includes(p)) ||
        parts.some(p => p.startsWith('.dev.vars')) ||
        parts.some(p => /^\.env($|\.)/.test(p) && p !== '.env.example') ||
        /\.(?:sqlite\d*|db|synvora-links)(?:-.+)?$|\.(?:pem|key|pfx|log)$/i.test(name) || /^backend\/data\//i.test(file)) {
      throw new Error('Review excluded release path: ' + file);
    }
  }
}

function saveOrMatch(file, contents, create) {
  if (create && !fs.existsSync(file)) fs.writeFileSync(file, contents, { flag: 'wx' });
  if (!fs.readFileSync(file).equals(contents)) {
    throw new Error('Conflicting artifact. Preserve and review ' + path.basename(file));
  }
}

function prepare(mode) {
  if (!['source', 'check'].includes(mode)) throw new Error('Choose source or check');
  if (!/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(version)) throw new Error('Invalid package version');
  if (path.resolve(git('rev-parse', '--show-toplevel').toString().trim()) !== root) {
    throw new Error('Run from the Synvora Git checkout, outside any extracted source copy.');
  }
  if (git('status', '--porcelain', '--untracked-files=all').length) {
    throw new Error('Review uncommitted files before preparing a release.');
  }
  const revision = git('rev-parse', 'HEAD').toString().trim();
  const files = git('ls-tree', '-rz', '--name-only', revision).toString().split('\0').filter(Boolean);
  reviewFiles(files);
  const dir = path.join(root, 'release');
  const prefix = 'Synvora-' + version;
  const archive = path.join(dir, prefix + '-source.zip');
  const bytes = git('archive', '--format=zip', '--prefix=' + prefix + '/', revision);
  if (mode === 'source') fs.mkdirSync(dir, { recursive: true });
  saveOrMatch(archive, bytes, mode === 'source');
  console.log(revision, files.length, 'tracked files');
  function checksum(file, data, create) {
    const line = digest(data) + '  ' + path.basename(file) + '\n';
    saveOrMatch(file + '.sha256', Buffer.from(line), create);
    console.log(line.trimEnd());
  }
  checksum(archive, bytes, mode === 'source');
  if (mode === 'check') {
    const installer = path.join(dir, 'Synvora-Setup-' + version + '-x64.exe');
    const payload = fs.readFileSync(installer);
    if (payload.length < 2 || payload.readUInt16LE(0) !== 0x5a4d) throw new Error('Expected a Windows executable');
    checksum(installer, payload, true);
  }
}

if (require.main === module) {
  try { prepare(process.argv[2]); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { reviewFiles, saveOrMatch };
