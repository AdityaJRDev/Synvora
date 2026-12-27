// Synvora Relay v1. Both runtimes use this bounded, in-memory switch.
// The relay handles opaque TLS records. It never dials a target or opens a project.
export const maxFrame = 65536 + 4;
const lifetime = 8 * 60 * 60 * 1000;
const maxQueue = 8 * 1024 * 1024;

export function handshake(path, room, origin) {
  if (origin != null || typeof room !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(room)) return null;
  if (path !== '/v1/host' && path !== '/v1/join') return null;
  return { room, host: path === '/v1/host' };
}

export class Switch {
  constructor() {
    this.peers = new Map();
    this.hosts = new Map();
    this.attempts = new Map();
  }

  reserve({ room, host }, ip) {
    const now = Date.now();
    for (const [key, value] of this.attempts) if (value.until <= now) this.attempts.delete(key);
    if (!this.attempts.has(ip)) {
      if (this.attempts.size >= 1024) return 429;
      this.attempts.set(ip, { until: now + 60000, count: 0 });
    }
    if (++this.attempts.get(ip).count > 40) return 429;
    const owner = this.hosts.get(room);
    if (host) {
      if (owner) return 409;
      if (this.hosts.size >= 12) return 503;
      return { room, channel: 0, expires: now + lifetime };
    }
    if (!owner) return 404;
    if (owner.clients.size >= 4) return 503;
    let channel;
    do { channel = crypto.getRandomValues(new Uint32Array(1))[0]; }
    while (!channel || owner.clients.has(channel));
    return { room, channel, expires: owner.expires };
  }

  attach(ws, info, restoring = false) {
    const { room, channel } = info;
    const peer = { ...info, ws, start: 0, count: 0, bytes: 0, first: !restoring };
    this.peers.set(ws, peer);
    if (!channel) {
      peer.clients = new Map();
      this.hosts.set(room, peer);
      if (!restoring) this.send(peer, 'synvora-relay/1');
    } else {
      const owner = this.hosts.get(room);
      if (!owner) return this.drop(ws);
      owner.clients.set(channel, peer);
      if (!restoring) this.send(owner, '+' + channel);
    }
  }

  send(peer, frame) {
    if (!peer) return;
    if (peer.ws.readyState !== 1 || peer.ws.bufferedAmount > maxQueue) return this.drop(peer.ws);
    try { peer.ws.send(frame); } catch { this.drop(peer.ws); }
  }

  message(ws, frame) {
    const peer = this.peers.get(ws);
    if (!peer) return;
    const { channel, room } = peer;
    const now = Date.now();
    if (now >= peer.expires) return this.drop(ws);
    if (now - peer.start >= 1000) {
      peer.start = now;
      peer.count = peer.bytes = 0;
    }
    const size = typeof frame === 'string' ? frame.length : frame.byteLength;
    peer.bytes += size;
    if (!size || size > maxFrame || ++peer.count > (channel ? 256 : 1024) ||
        peer.bytes > (channel ? 4 : 16) * 1024 * 1024) return this.drop(ws);
    if (typeof frame === 'string') {
      if (channel || !/^-[1-9]\d{0,9}$/.test(frame)) return this.drop(ws);
      const target = peer.clients.get(Number(frame.slice(1)));
      if (target) this.drop(target.ws);
      return;
    }
    if (channel) {
      if (size > maxFrame - 4) return this.drop(ws);
      // Require a TLS handshake record before forwarding a new guest stream.
      if (peer.first && new Uint8Array(frame)[0] !== 22) return this.drop(ws);
      peer.first = false;
      const bytes = new Uint8Array(size + 4);
      new DataView(bytes.buffer).setUint32(0, channel);
      bytes.set(new Uint8Array(frame), 4);
      this.send(this.hosts.get(room), bytes);
    } else {
      if (size <= 4) return this.drop(ws);
      const bytes = new Uint8Array(frame);
      const id = new DataView(bytes.buffer).getUint32(0);
      this.send(peer.clients.get(id), bytes.subarray(4));
    }
  }

  drop(ws) {
    const peer = this.peers.get(ws);
    if (!peer) return;
    this.peers.delete(ws);
    if (peer.channel) {
      const owner = this.hosts.get(peer.room);
      owner?.clients.delete(peer.channel);
      this.send(owner, '-' + peer.channel);
    } else {
      this.hosts.delete(peer.room);
      for (const guest of peer.clients.values()) this.drop(guest.ws);
    }
    try { ws.close(1000, 'Session closed'); } catch { /* transport gone */ }
  }

  expire() {
    for (const owner of this.hosts.values()) if (owner.expires <= Date.now()) this.drop(owner.ws);
  }
}

