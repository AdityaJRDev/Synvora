// Build-time dependency only. End-user runs never fetch code.
const { readFile, mkdir, writeFile, rename, rm } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const path = require('node:path');

const version = '3.14.11';
const file = path.join(__dirname, 'runtime', 'python-' + version + '.zip');
const url = 'https://github.com/brettcannon/cpython-wasi-build/releases/download/v' + version +
  '/python-' + version + '-wasi_sdk-24.zip';
const digest = 'b14b2a33a64ab8b48cc21ab0fcc87d6164de8b60edb174d75a031ccea5112a81';
function verify(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw new Error('The Python archive does not match the pinned release.');
  return bytes;
}
async function archive() {
  return verify(await readFile(file));
}
async function install() {
  try { await archive(); return; }
  catch (error) { if (error.code !== 'ENOENT') console.warn(error.message); }
  const local = process.env.SYNVORA_PYTHON_ARCHIVE;
  let bytes;
  if (local) bytes = await readFile(local);
  else {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw new Error('Python download failed with HTTP ' + response.status);
    bytes = Buffer.from(await response.arrayBuffer());
  }
  verify(bytes);
  await mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + process.pid + '.tmp';
  try {
    await writeFile(temp, bytes);
    await rename(temp, file);
  } finally { await rm(temp, { force: true }); }
}
if (require.main === module) install().then(() => require('./python-cache').populate()).catch(error => {
  console.error(error, 'For offline setup, supply SYNVORA_PYTHON_ARCHIVE and SYNVORA_WHEELHOUSE.');
  process.exitCode = 1;
});
module.exports = { archive };
