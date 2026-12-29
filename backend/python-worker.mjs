import { parentPort, workerData } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import sqlite from './database.js'
import { ConsoleStdout, File, OpenFile, WASI, wasi } from '@bjorn3/browser_wasi_shim'

import { filesystem, diskLimit } from './python-fs.mjs'

const { runtime, library, entries, path, stdin, database } = workerData
const db = database === undefined ? null : await sqlite.openDatabase(database)
library.push({ path: 'site-packages/synvora.py', data: readFileSync(new URL('./synvora.py', import.meta.url)) })
const fs = filesystem(entries, library)
// OpenFile's normal allocation and truncate methods can resize even a read-only file.
class Input extends OpenFile {
  fd_allocate() { return wasi.ERRNO_BADF }
  fd_filestat_set_size() { return wasi.ERRNO_BADF }
}
const input = new Input(new File(new TextEncoder().encode(stdin), { readonly: true }))
// Descriptor 5 is an in-memory request/response channel. It never opens a
// native file or passes a database handle into the Python interpreter.
let databaseError
let calls = 0
class DatabasePort extends Input {
  // WASI libc scans from fd 3 until BADF to discover preopened directories.
  fd_prestat_get() { return { ret: wasi.ERRNO_BADF, prestat: null } }
  fd_write(bytes) {
    let response
    try {
      if (!db) throw new Error('Enable Project database below the console before running this script.')
      if (databaseError) throw new Error(databaseError)
      if (++calls > 256 || bytes.length > 64000) throw new Error('Limit Python to 256 SQL calls of 64,000 bytes each.')
      const [sql, params] = JSON.parse(new TextDecoder().decode(bytes))
      if (typeof sql !== 'string' || sql.includes('\0') || !sql.isWellFormed() ||
        !Array.isArray(params) || params.length > 256 || params.some(value =>
          !(value === null || typeof value === 'boolean' || (typeof value === 'string' && !value.includes('\0') && value.isWellFormed()) ||
            (Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))))))
        throw new Error('Use SQL text and up to 256 string, numeric, boolean or None parameters. Keep integers within 53 bits.')
      const result = sqlite.execute(db, sql, params)
      if (!result.ok) throw new Error(result.output)
      const table = result.tables[0]
      if (table && new Set(table.columns).size !== table.columns.length)
        throw new Error('Use unique column aliases for Python dictionaries.')
      response = table ? { columns: table.columns, rows: table.rows } : { columns: [], rows: [] }
    } catch (error) {
      databaseError = String(error.message).slice(0, 500)
      response = { error: databaseError }
    }
    this.file.data = new TextEncoder().encode(JSON.stringify(response))
    this.file_pos = 0n
    return { ret: wasi.ERRNO_SUCCESS, nwritten: bytes.length }
  }
}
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
  [input, new ConsoleStdout(collect), new ConsoleStdout(collect), fs.root, fs.lib,
    new DatabasePort(new File(new Uint8Array(), { readonly: true }))], { debug: false })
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
if (ok && db && calls) {
  try {
    if (databaseError) throw new Error(databaseError)
    result.image = sqlite.snapshot(db, database)
  } catch (error) {
    result.ok = false
    result.output = 'Database unchanged. ' + error.message
  }
}
if (ok) {
  const { files, omitted } = fs.results()
  if (files.length) result.files = files
  if (omitted) result.omitted = omitted
}
db?.close()
parentPort.postMessage(result)
