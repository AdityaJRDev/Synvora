import { parentPort, workerData } from 'node:worker_threads'
import { ConsoleStdout, File, OpenFile, WASI, wasi } from '@bjorn3/browser_wasi_shim'

import { filesystem, diskLimit } from './python-fs.mjs'

const { runtime, library, entries, path, stdin } = workerData
const fs = filesystem(entries, library)
// OpenFile's normal allocation and truncate methods can resize even a read-only file.
class Input extends OpenFile {
  fd_allocate() { return wasi.ERRNO_BADF }
  fd_filestat_set_size() { return wasi.ERRNO_BADF }
}
const input = new Input(new File(new TextEncoder().encode(stdin), { readonly: true }))
const limit = 16000
const buffer = new Uint8Array(limit)
let length = 0
const overflow = new Error('Output limit')
function collect(bytes) {
  const n = Math.min(limit - length, bytes.length)
  buffer.set(bytes.subarray(0, n), length)
  length += n
  if (n < bytes.length) throw overflow
}
const system = new WASI(['/python', '-S', '-B', '-u', '/' + path],
  ['PYTHONHOME=/.runtime', 'PYTHONPATH=/.runtime/lib/python3.14:/:/.runtime/lib/site-packages', 'PYTHON_COLORS=0'],
  [input, new ConsoleStdout(collect), new ConsoleStdout(collect), fs.root, fs.lib], { debug: false })
fs.restrict(system)
const instance = await WebAssembly.instantiate(runtime, { wasi_snapshot_preview1: system.wasiImport })
let ok = false
let message = ''
try {
  const code = system.start(instance)
  ok = code === 0
  if (!ok && !length) message = 'Python exited with code ' + code + '.'
} catch (error) {
  message = error === overflow ? 'Output stopped at 16,000 bytes.' :
    error === diskLimit ? 'Python stopped at the temporary file limit.' : 'Python stopped. Check memory usage and unsupported system calls.'
}
let output = new TextDecoder().decode(buffer.subarray(0, length)).trimEnd()
if (!ok) {
  output = output.replace(/File "\/(?!\.runtime\/)/g, 'File "')
  if (output.includes('EOFError: EOF when reading a line')) message = 'Add one line per input() in Program input, then run again.'
  if (output.includes('ModuleNotFoundError:')) message = 'Check your saved files or open Packages to find a library by its import name.'
}
if (message) output = output.slice(0, limit - message.length - 1) + (output ? '\n' : '') + message
const result = { ok, output: output.slice(0, limit).toWellFormed() }
if (ok) {
  const { files, omitted } = fs.results()
  if (files.length) result.files = files
  if (omitted) result.omitted = omitted
}
parentPort.postMessage(result)
