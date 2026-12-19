// This worker owns one VM for one execution. No host filesystem, network or Node APIs.
const { parentPort, workerData } = require('node:worker_threads');
const { getQuickJS, shouldInterruptAfterDeadline } = require('quickjs-emscripten');

async function execute() {
  const engine = await getQuickJS();
  const vm = engine.newContext();
  vm.runtime.setMemoryLimit(16 * 1024 * 1024);
  vm.runtime.setMaxStackSize(512 * 1024);
  vm.runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + 1000));
  let output = '';
  const print = vm.newFunction('print', value => {
    if (output.length < 16000 && vm.typeof(value) === 'string') {
      output += vm.getString(value).slice(0, 16000 - output.length) + '\n';
    }
  });
  vm.setProp(vm.global, 'print', print);
  print.dispose();
  const setup = vm.evalCode([
    'const write = (...args) => print(args.map(x => typeof x === "object" ? JSON.stringify(x) : String(x)).join(" ").slice(0,16000));',
    'globalThis.console = {log:write, info:write, warn:write, error:write};'
  ].join('\n'));
  vm.unwrapResult(setup).dispose();
  const result = vm.evalCode(workerData.source, 'main.js', { type: 'global', compileOnly: workerData.check });
  const handle = result.error || result.value;
  if (result.error || (workerData.echo && vm.typeof(handle) !== 'undefined')) {
    output += vm.getString(handle).slice(0, 16000) + '\n';
  }
  handle.dispose();
  vm.dispose();
  parentPort.postMessage({ ok: !result.error, output: output.slice(0, 16000).trimEnd() });
}
execute();
