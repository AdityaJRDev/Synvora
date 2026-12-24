// Test what the installer actually carries without writing shortcuts or installing.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { verify } = require('../installation.cjs');
const { version } = require('../../package.json');

const root = path.resolve(__dirname, '../..');
const setup = path.join(root, 'release', 'Synvora-Setup-' + version + '-x64.exe');
const seven = path.join(root, 'node_modules/electron-winstaller/vendor/7z-x64.exe');
const base = path.join(root, 'desktop/.test-data');
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function testPayload() {
  fs.mkdirSync(base, { recursive: true });
  const temp = fs.mkdtempSync(path.join(base, 'Setup test '));
  const folder = path.join(temp, 'Synvora');
  function unpack(installer, destination) {
    fs.mkdirSync(destination);
    const extract = (...args) => execFileSync(seven, ['x', '-bd', '-y', ...args], { cwd: destination, windowsHide: true });
    extract(installer, '$PLUGINSDIR\\app-64.7z');
    extract(path.join(destination, '$PLUGINSDIR/app-64.7z'), '-o' + destination);
    return path.join(destination, 'Synvora.exe');
  }
  try {
    const args = [path.join(__dirname, 'smoke.cjs'), unpack(setup, folder)];
    if (process.argv.includes('--upgrade')) {
      const previous = path.join(root, 'release', 'Synvora-Setup-0.9.0-beta.1-x64.exe');
      assert.equal(digest(previous), '0729e63218fe2100020f211172f18a37776edad404ccb545283e51557a69c410',
        'Expected the published v0.9.0-beta.1 installer');
      args.push(unpack(previous, path.join(temp, 'Previous Synvora')));
    }
    for (const file of ['Synvora.exe', 'resources/app.asar', 'resources/synvora-install.json']) {
      assert.equal(digest(path.join(folder, file)), digest(path.join(root, 'release/win-unpacked', file)), file);
    }
    const count = await verify(path.join(folder, 'resources'), version);
    console.log('Verified installer payload and', count, 'application files. Launching from a path with spaces.');
    execFileSync(process.execPath, args,
      { cwd: root, stdio: 'inherit', windowsHide: true });
  } finally {
    if (path.dirname(fs.realpathSync(temp)) === fs.realpathSync(base) && path.basename(temp).startsWith('Setup test ')) {
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}
testPayload().catch(error => { console.error(error); process.exitCode = 1; });
