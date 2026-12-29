const { Worker } = require('node:worker_threads');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

function sql(source, signal, options = {}) {
  const stopped = { ok: false, output: 'SQL execution stopped.' };
  const failed = { ok: false, output: 'SQLite could not finish. Check the installation or try a smaller query.' };
  if (signal?.aborted) return Promise.resolve(stopped);
  return new Promise(resolve => {
    const worker = new Worker(require.resolve('./sql-worker'), { workerData: { source, ...options }, env: {},
      resourceLimits: { maxOldGenerationSizeMb: 48, maxYoungGenerationSizeMb: 8 } });
    const abort = () => finish(stopped);
    const seconds = options.upload ? 300 : 5;
    const timer = setTimeout(() => finish({ ok: false, output: 'SQL timed out after ' + seconds + ' seconds.' }), seconds * 1000);
    function finish(result) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      resolve(result);
    }
    signal?.addEventListener('abort', abort, { once: true });
    worker.once('message', finish);
    worker.once('error', () => finish(failed));
    worker.once('exit', () => finish(failed));
  });
}

function javascript(source, echo = false, check = false, typescript = false) {
  return new Promise(resolve => {
    const worker = new Worker(require.resolve('./quickjs'), { workerData: { source, echo, check, typescript }, env: {} });
    const finish = value => {
      clearTimeout(timer);
      worker.terminate();
      resolve(value);
    };
    const timer = setTimeout(() => finish({ ok: false, output: 'Execution timed out.' }), 3000);
    worker.once('message', finish);
    worker.once('error', () => finish({ ok: false, output: 'JavaScript runtime failed.' }));
  });
}

// Only server-generated IDs enter Docker options. Source and shell input go over stdin.
function dockerArgs(workspace, name, program) {
  if (!/^[a-f0-9]{24}$/.test(workspace)) throw new Error('Invalid workspace');
  return ['run', '--rm', '--pull=never', '--name', name, '-i', '--network=none',
    '--memory=192m', '--cpus=0.5', '--pids-limit=64', '--cap-drop=ALL',
    '--security-opt=no-new-privileges', '--read-only', '--tmpfs', '/tmp:size=32m',
    '--user', 'node', '-v', 'nexus-' + workspace + ':/workspace', '-w', '/workspace',
    'synvora-runner:local', 'timeout', '10', program];
}

function docker(workspace, program, input) {
  return new Promise(resolve => {
    const name = 'synvora-run-' + randomUUID();
    const child = spawn('docker', dockerArgs(workspace, name, program), { windowsHide: true });
    let output = '';
    const collect = data => { output += data.toString().slice(0, 16000 - output.length); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.stdin.on('error', () => {}); // A command can exit before consuming stdin.
    child.stdin.end(input + '\n');
    const timer = setTimeout(() => {
      child.kill();
      const cleanup = spawn('docker', ['rm', '-f', name], { windowsHide: true, stdio: 'ignore' });
      cleanup.on('error', () => {});
      resolve({ ok: false, output: 'Docker timed out.' });
    }, 15000);
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ ok: false, output: 'Docker is unavailable. Check the Docker installation.' });
    });
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ ok: code === 0, output: output.trimEnd() });
    });
  });
}

module.exports = { javascript, sql, docker, dockerArgs };
