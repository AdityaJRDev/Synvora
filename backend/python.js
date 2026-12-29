const { Worker } = require('node:worker_threads');
const { promisify } = require('node:util');
const { unzip } = require('fflate');
const { archive } = require('./install-python');
const { requirementsFile, resolveRequirements } = require('./requirements.cjs');
const { packageFiles } = require('./python-cache');

// Cache compiled instructions only. Every run creates a new interpreter and memory.
let distribution;
const compiled = new Map();
async function loadPython() {
  const files = await promisify(unzip)(await archive(), {
    filter: ({ name }) => name === 'python.wasm' || (name.startsWith('lib/') && name.endsWith('.py')),
  });
  const library = Object.entries(files).filter(([name]) => name.startsWith('lib/'))
    .map(([name, data]) => ({ path: name.slice(4), data }));
  return { bytes: Buffer.from(files['python.wasm']), library };
}

async function compilePython(extended) {
  distribution ??= loadPython().catch(error => { distribution = undefined; throw error; });
  const { bytes, library } = await distribution;
  // Pinned CPython 3.14.11 declares 640 initial pages. Verify its memory
  // section, then add a maximum of 1024 or 2048 64-KiB pages in memory.
  const offset = 13097;
  if (!bytes.subarray(offset, offset + 6).equals(Buffer.from([5, 4, 1, 0, 0x80, 5])))
    throw new Error('Unexpected Python memory declaration');
  const runtime = await WebAssembly.compile(Buffer.concat([
    bytes.subarray(0, offset), Buffer.from([5, 6, 1, 1, 0x80, 5, 0x80, extended ? 16 : 8]), bytes.subarray(offset + 6),
  ]));
  return { runtime, library };
}

const stopped = { ok: false, output: 'Python execution stopped.' };
const unavailable = { ok: false, output: 'Python could not start. Check the Synvora installation.' };

async function python(source, path, stdin = '', signal, options = {}) {
  if (signal?.aborted) return stopped;
  const entries = options.entries || [{ path, code: source, folder: false }];
  const resolved = resolveRequirements(requirementsFile(entries)?.code);
  if (resolved.error) return { ok: false, output: resolved.error };
  let modules;
  try { modules = await packageFiles(resolved.packages); }
  catch (error) { return { ok: false, output: error.message }; }
  if (signal?.aborted) return stopped;
  try {
    const extended = options.extended === true;
    const seconds = extended ? 10 : 5;
    if (!compiled.has(extended)) compiled.set(extended, compilePython(extended)
      .catch(error => { compiled.delete(extended); throw error; }));
    const { runtime, library } = await compiled.get(extended);
    if (signal?.aborted) return stopped;
    return await new Promise(resolve => {
      const worker = new Worker(require.resolve('./python-worker.mjs'), {
        workerData: { runtime, library: library.concat(modules), entries, path, stdin, database: options.database }, env: {},
        resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 8 },
      });
      let finished = false;
      function finish(result) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        worker.terminate();
        resolve(result);
      }
      const abort = () => finish(stopped);
      const timer = setTimeout(() => finish({ ok: false, output: 'Python timed out after ' + seconds + ' seconds.' }), seconds * 1000);
      signal?.addEventListener('abort', abort, { once: true });
      worker.once('message', finish);
      worker.once('error', () => finish(unavailable));
      worker.once('exit', () => finish(unavailable));
    });
  } catch { return unavailable; }
}

module.exports = { python };
