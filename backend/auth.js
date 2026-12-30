const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const derive = promisify(scrypt);
async function hash(password, salt = randomBytes(16).toString('hex')) {
  const key = await derive(password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 });
  return salt + ':' + key.toString('hex');
}

async function verify(password, stored) {
  const candidate = await hash(password, stored?.split(':')[0]);
  return Boolean(stored && stored.length === candidate.length &&
    timingSafeEqual(Buffer.from(stored), Buffer.from(candidate)));
}

function sessions(io, secure) {
  const active = new Map();
  const listeners = new Set();
  const lifetime = 12 * 3600;
  function revoke(key) {
    const session = active.get(key);
    if (!session) return;
    clearTimeout(session.timer);
    session.revoked = true;
    active.delete(key);
    io.in('session:' + key).disconnectSockets(true);
    for (const listener of listeners) listener(session);
  }
  return {
    get(req) {
      const key = req.headers.cookie?.match(/(?:^|;\s*)synvora=([0-9a-f]{64})(?:;|$)/)?.[1];
      return active.get(key);
    },
    issue(res, user) {
      const key = randomBytes(32).toString('hex');
      const timer = setTimeout(() => revoke(key), lifetime * 1000).unref();
      active.set(key, { key, user, timer });
      res.cookie('synvora', key, { httpOnly: true, sameSite: 'strict', secure, maxAge: lifetime * 1000 });
      return active.get(key);
    },
    revoke,
    onRevoke(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    close() { for (const key of active.keys()) revoke(key); },
  };
}

module.exports = { hash, verify, sessions };
