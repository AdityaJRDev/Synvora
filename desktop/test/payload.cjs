// Test what the installer actually carries without writing shortcuts or installing.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { verify } = require('../installation.cjs');
const { version } = require('../../package.json');

const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'release', process.env.SYNVORA_TEST_STAGED === '1' ? 'v' + version : '');
const setup = path.join(output, 'Synvora-Setup-' + version + '-x64.exe');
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
    const flags = process.argv.slice(2);
    if (flags.length) {
      const paths = { '--upgrade': '0.9.0-beta.1', '--from-rc1': '1.0.0-rc.1', '--from-rc2': '1.0.0-rc.2',
        '--from-v11': '1.1.0-beta.1', '--from-v12': '1.2.0-beta.1', '--from-v13': '1.3.0-beta.1',
        '--from-v14': '1.4.0-beta.1', '--from-v15': '1.5.0-beta.2', '--from-v16': '1.6.0-beta.1',
        '--from-v17': '1.7.0-beta.1', '--from-v18': '1.8.0-beta.1', '--from-v19': '1.9.0-beta.1', '--from-v110': '1.10.0-beta.1', '--from-v111': '1.11.0-beta.1', '--from-v112': '1.12.0-beta.1', '--from-v113': '1.13.0-beta.1', '--from-v114': '1.14.0-beta.1', '--from-v115': '1.15.0-beta.1', '--from-v116': '1.16.0-beta.1', '--from-v117': '1.17.0-beta.1', '--from-v118': '1.18.0-beta.1',
        '--from-v2-beta': '2.0.0-beta.1', '--from-v2-rc1': '2.0.0-rc.1' };
      assert.ok(flags.length === 1 && Object.hasOwn(paths, flags[0]),
        'Choose one upgrade path using ' + Object.keys(paths).join(', '));
      const from = paths[flags[0]];
      assert.notEqual(from, version, 'An upgrade test requires two different versions');
      const name = 'Synvora-Setup-' + from + '-x64.exe';
      const previous = [path.join(root, 'release', name), path.join(root, 'release', 'v' + from, name)].find(fs.existsSync);
      assert.ok(previous, 'Missing ' + name);
      // Keep local installer checks separate from the published baselines used in CI.
      const local = {
        '1.18.0-beta.1': 'ab40d82a648c5a3477bf87769642e61173c325e5bda2fc95268f24dc80a26b7c',
        '1.17.0-beta.1': 'eb8d245da2571c22594e56d49142fb0e677c67b1ff0648c00df6fcf7a8d9ff07',
        '1.16.0-beta.1': 'e31ed669c773394d6e9d47755b369efb98b8427175f57a6a5c7aea65a4a99530',
        '1.15.0-beta.1': '94daa6d97e01e55f635681108b3e141643e4c1a8eb87100f6dd8ebc0924742a1',
        '1.14.0-beta.1': '215c2e946df6f379c186f152b02b0ca5402e94e271ea7ac388431695fab92aaf',
        '1.13.0-beta.1': '639411e4a07a6fdc01b87c8cf043481a4023e98515f8a430f76e892a6cfb81fb',
        '1.4.0-beta.1': '86a5e60a4a1d2e6578977bfb861e11a9d73a34a0da59f506eb82269949a25940',
        '1.6.0-beta.1': '30911d3ac11b2855c79dde86b473dfaf62edfa1c9a93c0a1d8db5b84138d7261',
        '1.12.0-beta.1': 'f5443b4e556aa4870a02537767e10ceecf678503e776edbdc07253bfa35dad7d',
        '1.11.0-beta.1': 'e45fb08e8548e9160a9f429b9a1201dc7c537e8be15d16b76c30d48a0b073fc1',
        '1.10.0-beta.1': '48269091209ecc230f1f5bd5143b81825920cac21283a36a5a7b018de9f64299',
        '1.9.0-beta.1': 'b1aff59d8c3c18edc92841bb49ab9a1e3ae2803de8a05c11c62e5c40ac4c4c41',
        '1.8.0-beta.1': '48dfeedff523223c9b746f6e069e8223243bbf3b4a509c24a67d8d33024c926a',
        '1.7.0-beta.1': '07f0f3df64305f47f1501f2d8a309a6fd7072407eaf37e7a958b1fd5a5c27ec4',
      };
      const expected = local[from] || require('./baselines.json')[from];
      assert.equal(digest(previous), expected, 'Expected the verified v' + from + ' installer');
      args.push(unpack(previous, path.join(temp, 'Previous Synvora')), from);
    }
    for (const file of ['Synvora.exe', 'resources/app.asar', 'resources/synvora-install.json']) {
      assert.equal(digest(path.join(folder, file)), digest(path.join(output, 'win-unpacked', file)), file);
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
