const { createHash } = require('node:crypto');
const { readFile, mkdir, writeFile, rename, rm } = require('node:fs/promises');
const path = require('node:path');
const { unzipSync } = require('fflate');
const catalog = require('./python-packages.json');

const cache = path.join(__dirname, 'runtime', 'wheels');
function filename(item) {
  const url = new URL(item.url);
  const name = path.posix.basename(url.pathname);
  if (url.origin !== 'https://files.pythonhosted.org' || !/^[\w.-]+-py(?:2\.py)?3-none-any\.whl$/.test(name))
    throw new Error('Invalid Python package catalog entry.');
  return name;
}
function verify(item, bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== item.sha256)
    throw new Error('Checksum mismatch for ' + item.name);
  return bytes;
}

// Only the setup command downloads wheels. An offline source build may point
// SYNVORA_WHEELHOUSE at an existing directory containing the same pinned files.
async function populate({ directory = cache, source = process.env.SYNVORA_WHEELHOUSE, download = fetch } = {}) {
  await mkdir(directory, { recursive: true });
  async function install(item) {
    const name = filename(item);
    const target = path.join(directory, name);
    try { verify(item, await readFile(target)); return; }
    catch (error) { if (error.code !== 'ENOENT') console.warn(error.message); }
    let bytes;
    if (source) bytes = await readFile(path.join(source, name));
    else {
      const response = await download(item.url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
      if (!response.ok) throw new Error('Could not download ' + name + ' (HTTP ' + response.status + ')');
      bytes = Buffer.from(await response.arrayBuffer());
    }
    verify(item, bytes);
    const temp = target + '.' + process.pid + '.tmp';
    try {
      await writeFile(temp, bytes, { flag: 'wx' });
      await rename(temp, target);
    } finally { await rm(temp, { force: true }); }
  }
  for (let i = 0; i < catalog.length; i += 4) await Promise.all(catalog.slice(i, i + 4).map(install));
}

// No extraction to disk. Only preselected immutable wheels reach the unzipper.
async function packageFiles(packages, directory = cache) {
  const files = [];
  for (const item of packages.values()) {
    try {
      const bytes = verify(item, await readFile(path.join(directory, filename(item))));
      const wheel = unzipSync(bytes, { filter: ({ name }) => !name.endsWith('/') && !name.endsWith('.pth') });
      for (const [name, data] of Object.entries(wheel)) {
        if (name.includes('\\') || name.split('/').some(p => !p || p === '.' || p === '..'))
          throw new Error('Invalid wheel path');
        files.push({ path: 'site-packages/' + name, data });
      }
    } catch {
      throw new Error('Offline cache unavailable for ' + item.name + '. Repair Synvora or rerun setup on the host.');
    }
  }
  return files;
}

module.exports = { populate, packageFiles };
