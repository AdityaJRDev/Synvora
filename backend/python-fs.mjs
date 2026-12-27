import { Directory, File, OpenFile, PreopenDirectory, wasi } from '@bjorn3/browser_wasi_shim'
import project from './project.js'

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const maxFile = 256000n
export const diskLimit = new Error('Temporary file limit reached.')

// Both trees exist only for this invocation. No Node or host file handles.
function mount(root, entries, readOnly) {
  const tree = new PreopenDirectory(root, new Map())
  for (const { path, data, folder } of entries) {
    const parts = path.split('/')
    const name = folder ? null : parts.pop()
    let dir = tree.dir
    for (const part of parts) {
      if (!dir.contents.has(part)) dir.contents.set(part, new Directory(new Map()))
      dir = dir.contents.get(part)
    }
    if (name) dir.contents.set(name, new File(data, { readonly: readOnly }))
  }
  return tree
}

export function filesystem(entries, library) {
  const before = new Map(entries.filter(f => !f.folder).map(f => [f.path, f.code]))
  const root = mount('/', entries.map(f => ({ ...f, data: encoder.encode(f.code) })), false)
  const lib = mount('/.runtime/lib', library, true)

  function restrict(system) {
    const api = system.wasiImport
    const readonly = new WeakSet([lib])
    let remaining = 1024000n
    let creates = 0
    // The shim backs files with JS arrays, outside the WebAssembly heap.
    // Charge cumulative writes and sparse growth even if a file is later removed.
    function charge(file, end, length) {
      if (end < 0n || end > maxFile) throw diskLimit
      const growth = end - file.size
      remaining -= growth > length ? growth : length
      if (remaining < 0n) throw diskLimit
    }
    function guard(file) {
      const write = file.fd_write.bind(file)
      const pwrite = file.fd_pwrite.bind(file)
      const resize = file.fd_filestat_set_size.bind(file)
      file.fd_write = bytes => {
        const n = BigInt(bytes.length)
        charge(file.file, file.file_pos + n, n)
        return write(bytes)
      }
      file.fd_pwrite = (bytes, offset) => {
        const n = BigInt(bytes.length)
        charge(file.file, offset + n, n)
        return pwrite(bytes, offset)
      }
      file.fd_filestat_set_size = size => {
        charge(file.file, size, size)
        return resize(size)
      }
    }
    const open = api.path_open
    api.path_open = (...args) => {
      const [fd, , , len, flags] = args
      const protectedDir = readonly.has(system.fds[fd])
      if (len > 1024 || system.fds.length >= 4096) throw diskLimit
      if (flags & (wasi.OFLAGS_CREAT | wasi.OFLAGS_TRUNC)) {
        if (protectedDir) return wasi.ERRNO_ROFS
        if (++creates > 256) throw diskLimit
      }
      const status = open(...args)
      if (!status) {
        // browser_wasi_shim 0.4.2 appends each opened descriptor to fds.
        const opened = system.fds.at(-1)
        if (protectedDir) readonly.add(opened)
        if (opened instanceof OpenFile) {
          if (protectedDir) opened.fd_filestat_set_size = () => wasi.ERRNO_ROFS
          else guard(opened)
        }
      }
      return status
    }
    for (const op of ['path_create_directory', 'path_remove_directory', 'path_unlink_file']) {
      const original = api[op]
      api[op] = (fd, ptr, len) => {
        if (readonly.has(system.fds[fd])) return wasi.ERRNO_ROFS
        if (len > 1024 || (op === 'path_create_directory' && ++creates > 256)) throw diskLimit
        return original(fd, ptr, len)
      }
    }
    // Do not allow aliases, directory cycles or moves between mounts.
    for (const op of ['path_link', 'path_symlink', 'path_rename', 'fd_allocate'])
      api[op] = () => wasi.ERRNO_NOTSUP
  }

  function results() {
    const files = []
    let bytes = 0, omitted = 0
    function visit(dir, prefix, depth) {
      for (const [name, child] of dir.contents) {
        const path = prefix + name
        if (child instanceof Directory) {
          if (depth < 10) visit(child, path + '/', depth + 1)
          else omitted++
          continue
        }
        try {
          const code = decoder.decode(child.data)
          if (before.get(path) === code) continue
          project.checkPath(path, false)
          project.checkCode(code)
          if (files.length >= 16 || bytes + child.data.length > 128000) { omitted++; continue }
          bytes += child.data.length
          files.push({ path, code, changed: before.has(path) })
        } catch { omitted++ }
      }
    }
    visit(root.dir, '', 1)
    return { files, omitted }
  }
  return { root, lib, restrict, results }
}
