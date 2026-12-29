const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

function uploads() {
  let pending;
  function clear() {
    if (!pending) return;
    clearTimeout(pending.timer);
    fs.rmSync(pending.file, { force: true });
    pending = undefined;
  }
  function extend() {
    clearTimeout(pending.timer);
    pending.timer = setTimeout(clear, 120000).unref();
  }
  function start(size, seq) {
    if (!Number.isSafeInteger(size) || size < 1 || size > 1024 ** 3) return { error: 'Choose a CSV up to 1 GiB.' };
    clear();
    const token = randomUUID();
    const file = join(tmpdir(), 'synvora-' + randomUUID() + '.csv');
    fs.writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
    pending = { file, token, seq, size, offset: 0 };
    extend();
    return { token };
  }
  function chunk({ token, offset, bytes }) {
    if (!pending || token !== pending.token || offset !== pending.offset ||
        !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 262144 || offset + bytes.length > pending.size)
      return { error: 'Upload expired or incomplete. Choose the file again.' };
    fs.appendFileSync(pending.file, bytes);
    pending.offset += bytes.length;
    extend();
    return { offset: pending.offset };
  }
  function finish(token, seq) {
    if (!pending || pending.token !== token || seq !== pending.seq || pending.offset !== pending.size) return;
    const file = pending.file;
    clearTimeout(pending.timer);
    pending = undefined;
    return file;
  }
  return { start, chunk, finish, clear, accepts: token => pending && pending.token === token };
}

module.exports = { uploads };
