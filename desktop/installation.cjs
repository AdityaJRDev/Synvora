const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const filename = 'synvora-install.json';
const required = [
  'frontend/dist/favicon.svg', 'frontend/dist/icons.svg', 'frontend/dist/manrope-license.txt',
  'frontend/dist/plex-mono-license.txt', 'frontend/dist/third-party-licenses.md',
  'desktop/service.cjs', 'backend/package.json', 'backend/config/db.js', 'backend/server.js',
  'backend/auth.js', 'backend/workspace.js', 'backend/history.js', 'backend/coedit.js',
  'backend/preview.js', 'backend/preview-runtime.js', 'backend/quickjs.js', 'backend/runner.js',
  'backend/engine.js', 'backend/pages.js', 'backend/upload.js',
  'backend/node_modules/@sqlite.org/sqlite-wasm/package.json',
  'backend/node_modules/@sqlite.org/sqlite-wasm/dist/node.mjs',
  'backend/node_modules/@sqlite.org/sqlite-wasm/dist/sqlite3.wasm',
  'backend/audit.js', 'backend/external.js', 'backend/external-query.js', 'backend/database-sync.js', 'backend/sync-merge.js', 'backend/connection-vault.js', 'backend/connection-manager.js', 'backend/node_modules/mysql2/package.json', 'backend/node_modules/pg-cursor/package.json',
  'backend/access.js', 'backend/postgres.js', 'backend/node_modules/pg/package.json', 'backend/node_modules/pg/lib/index.js',
  'backend/database.js', 'backend/csv.js', 'backend/synvora.py',
  'backend/sql-worker.js', 'backend/node_modules/sql.js/package.json', 'backend/node_modules/sql.js/LICENSE',
  'backend/node_modules/sql.js/dist/sql-wasm.js', 'backend/node_modules/sql.js/dist/sql-wasm.wasm',
  'backend/python.js', 'backend/python-worker.mjs', 'backend/PYTHON-LICENSE.txt', 'backend/PYTHON-NOTICE.txt',
  'backend/install-python.js', 'backend/python-fs.mjs', 'backend/PYTHON-BUILD-LICENSE.txt',
  'backend/python-cache.js', 'backend/requirements.cjs', 'backend/python-packages.json',
  ...require('../backend/python-packages.json').map(item => 'backend/runtime/wheels/' + item.url.split('/').at(-1)),
  'backend/runtime/python-3.14.11.zip', 'backend/node_modules/fflate/lib/index.cjs',
  'backend/node_modules/fflate/package.json', 'backend/node_modules/fflate/lib/node.cjs',
  'backend/node_modules/fflate/lib/node-worker.cjs',
  'backend/node_modules/@bjorn3/browser_wasi_shim/LICENSE-MIT',
  'backend/node_modules/@bjorn3/browser_wasi_shim/package.json',
  ...['index', 'wasi', 'wasi_defs', 'fd', 'debug', 'fs_mem', 'fs_opfs', 'strace']
    .map(name => 'backend/node_modules/@bjorn3/browser_wasi_shim/dist/' + name + '.js'),
  'backend/git.js', 'backend/git-merge.js', 'backend/git-ignore.js', 'backend/git-pulls.js', 'backend/git-board.js', 'backend/presentation.js', 'backend/project.js', 'backend/languages.json', 'backend/team.js', 'backend/relay.js', 'frontend/dist/index.html',
];

async function digest(root, file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path.join(root, file))) hash.update(chunk);
  return hash.digest('hex');
}

// Bound open handles and peak memory while verifying the bundled runtimes.
async function hashFiles(root, files) {
  const hashes = {};
  const queue = files.values();
  async function worker() {
    for (const file of queue) hashes[file] = await digest(root, file);
  }
  await Promise.all(Array.from({ length: 8 }, worker));
  return Object.fromEntries(files.map(file => [file, hashes[file]]));
}

// electron-builder runs this on the staged files before producing the installer.
async function record(resources, version, buildRoot) {
  const root = path.join(resources, 'hub');
  const meta = JSON.parse(await fs.readFile(path.join(root, 'backend/package.json'), 'utf8'));
  if (meta.version !== version) throw new Error('Application and service versions differ.');
  const files = [...required];
  const assets = await fs.readdir(path.join(root, 'frontend/dist/assets'));
  for (const name of assets) files.push('frontend/dist/assets/' + name);
  const html = await fs.readFile(path.join(root, 'frontend/dist/index.html'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="\/assets\/([^"]+)"/g)) {
    if (!assets.includes(match[1])) throw new Error('Missing build asset ' + match[1]);
  }
  const hashes = await hashFiles(root, files);
  // index.html alone misses lazy imports, including Git, the editor and Sync Center.
  const expected = await fs.readdir(path.join(buildRoot, 'frontend/dist/assets'));
  if (expected.length !== assets.length || expected.some(name => !assets.includes(name)))
    throw new Error('Packaged assets differ from the frontend build.');
  const source = await hashFiles(buildRoot, files.filter(file => file.startsWith('frontend/dist/')));
  for (const file of Object.keys(source)) {
    if (source[file] !== hashes[file]) throw new Error('Stale packaged file: ' + file);
  }
  await fs.writeFile(path.join(resources, filename), JSON.stringify({ version, hashes }));
  await verify(resources, version);
}

// This detects incomplete or mixed installations. It is not a publisher signature.
async function verify(resources, expected) {
  try {
    const { version, hashes } = JSON.parse(await fs.readFile(path.join(resources, filename), 'utf8'));
    const files = Object.keys(hashes);
    if (version !== expected || required.some(file => !Object.hasOwn(hashes, file)) ||
        !files.some(file => /^frontend\/dist\/assets\/index-[\w-]+\.js$/.test(file))) {
      throw new Error('The installation does not match Synvora ' + expected + '.');
    }
    const root = path.join(resources, 'hub');
    const assets = await fs.readdir(path.join(root, 'frontend/dist/assets'));
    for (const name of assets) {
      if (!Object.hasOwn(hashes, 'frontend/dist/assets/' + name)) throw new Error('Unlisted asset: ' + name);
    }
    for (const file of files) {
      if (!required.includes(file) && !/^frontend\/dist\/assets\/[\w.-]+$/.test(file))
        throw new Error('Unexpected file in installation list.');
    }
    const actual = await hashFiles(root, files);
    for (const file of files) {
      if (actual[file] !== hashes[file]) throw new Error('File mismatch in ' + file);
    }
    return files.length;
  } catch (error) {
    throw new Error('Installation check failed. Reinstall Synvora ' + expected +
      ' from a trusted installer. Your library is stored separately.\n\n' + error.message);
  }
}

module.exports = { record, verify, required };
