// Outer WebSocket -> Synvora Relay -> outer WebSocket. The guest and host
// terminate the *inner* TLS connection. Only its ciphertext crosses the switch.
const { Agent } = require('node:https');
const tls = require('node:tls');
const net = require('node:net');
const dns = require('node:dns');
const { WebSocket, createWebSocketStream } = require('ws');

const community = 'wss://synvora-relay-v1.delulusolulu.workers.dev';
const maxQueue = 8 * 1024 * 1024;

function endpoint(input, testing = false) {
  if (typeof input !== 'string' || input.length > 256) throw Error('Invalid relay');
  if (testing && /^ws:\/\/127\.0\.0\.1:\d{4,5}$/.test(input) && new URL(input).origin === input) return input;
  if (!/^wss:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(input) ||
      new URL(input).origin !== input || /\.(local|lan|internal|localhost|home|arpa)$/.test(input)) throw Error('Invalid relay');
  return input;
}

function defaultRelay(testing) {
  try { return endpoint(process.env.SYNVORA_RELAY_URL || community, testing); }
  catch { return ''; }
}

// Resolve once and connect only to a public IPv4 answer. Do not follow redirects,
// contact link-local services, or pass credentials supplied in a relay address.
function publicLookup(host, options, callback) {
  dns.lookup(host, { family: 4, all: true }, (error, records) => {
    if (error) return callback(error);
    const valid = records.filter(({ address }) => {
      const [a, b] = address.split('.').map(Number);
      return a > 0 && a < 224 && ![10, 127].includes(a) &&
        !(a === 169 && b === 254) && !(a === 100 && b >= 64 && b <= 127) &&
        !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && [0, 168].includes(b)) &&
        !(a === 198 && [18, 19].includes(b));
    });
    if (!valid.length) return callback(Error('No public relay address'));
    if (options.all) callback(null, valid);
    else callback(null, valid[0].address, 4);
  });
}

// A TLS write can contain several records. Split the byte stream into bounded
// WebSocket messages in order, acknowledging only after the last chunk drains.
class RelaySocket extends WebSocket {
  send(data, options, callback) {
    if (typeof options === 'function') { callback = options; options = undefined; }
    if (Buffer.isBuffer(data) && data.length > 65536 && callback) {
      return super.send(data.subarray(0, 65536), options, error => {
        if (error) callback(error);
        else this.send(data.subarray(65536), options, callback);
      });
    }
    return super.send(data, options, callback);
  }
}

function dial(url, room, side) {
  return new RelaySocket(url + '/v1/' + side, {
    headers: { 'X-Synvora-Room': room }, lookup: publicLookup, family: 4,
    handshakeTimeout: 9000, maxPayload: 65540, perMessageDeflate: false,
    followRedirects: false, rejectUnauthorized: true,
  });
}

// Socket.IO supplies its usual per-invite certificate pin on every attempt.
// An agent creates a fresh relay channel for each reconnect, without a guest listener.
class RelayAgent extends Agent {
  constructor(url, room) {
    super({ keepAlive: false, maxCachedSessions: 0 });
    this.url = url;
    this.room = room;
  }

  createConnection(options) {
    const ws = dial(this.url, this.room, 'join');
    const tunnel = createWebSocketStream(ws);
    const socket = tls.connect({
      socket: tunnel, minVersion: 'TLSv1.3', ca: options.ca,
      host: '127.0.0.1', checkServerIdentity: options.checkServerIdentity || tls.checkServerIdentity,
      rejectUnauthorized: true,
    });
    tunnel.on('error', error => socket.destroy(error));
    socket.once('close', () => tunnel.destroy());
    return socket;
  }
}

function publish(url, room, port, status) {
  let relay, stopped = false, retries = 0, retry, heartbeat, timer;
  let resolve, reject;
  const ready = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  function stop() {
    stopped = true;
    clearTimeout(retry);
    clearTimeout(timer);
    clearInterval(heartbeat);
    // Decline new pipes immediately, but forward the final encrypted close
    // notifications on existing connections before ending the relay session.
    const closing = relay;
    if (closing?.readyState === WebSocket.OPEN) {
      setTimeout(() => closing.close(), 350).unref();
    } else closing?.terminate();
    reject(Error('Relay closed'));
  }

  function connect() {
    const ws = relay = dial(url, room, 'host');
    const pipes = new Map();
    let accepted = false, alive = true, capacity = false;
    timer = setTimeout(() => ws.terminate(), 10000);
    ws.on('unexpected-response', (_, res) => {
      capacity = res.statusCode === 429 || res.statusCode === 503;
      res.destroy();
      ws.terminate();
    });
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => { alive = true; });
    function send(data) {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > maxQueue) return ws.terminate();
      ws.send(data);
    }
    function add(id) {
      if (pipes.has(id) || pipes.size >= 4) return send('-' + id);
      // The destination is always our own isolated, temporary team endpoint.
      const stream = net.connect({ host: '127.0.0.1', port });
      pipes.set(id, stream);
      stream.on('error', () => stream.destroy());
      stream.on('data', chunk => {
        for (let offset = 0; offset < chunk.length; offset += 65536) {
          const prefix = Buffer.alloc(4);
          prefix.writeUInt32BE(id);
          send(Buffer.concat([prefix, chunk.subarray(offset, offset + 65536)]));
        }
      });
      stream.once('close', () => {
        if (pipes.delete(id)) send('-' + id);
      });
    }
    ws.on('message', (data, binary) => {
      if (stopped) return;
      if (!accepted) {
        if (binary || data.toString() !== 'synvora-relay/1') return ws.terminate();
        accepted = true;
        clearTimeout(timer);
        heartbeat = setInterval(() => {
          if (!alive) return ws.terminate();
          alive = false;
          if (ws.readyState === WebSocket.OPEN) ws.ping();
        }, 20000);
        if (retries) status('online');
        retries = 0;
        return resolve();
      }
      if (!binary) {
        const frame = data.toString();
        const id = Number(frame.slice(1));
        if (!/^[+-][1-9]\d{0,9}$/.test(frame) || id > 0xffffffff) return ws.terminate();
        if (frame[0] === '+') add(id);
        else pipes.get(id)?.destroy();
      } else {
        if (data.length <= 4) return ws.terminate();
        const stream = pipes.get(data.readUInt32BE(0));
        if (stream && !stream.destroyed) {
          if (stream.writableLength > maxQueue) stream.destroy();
          else stream.write(data.subarray(4));
        }
      }
    });
    ws.once('close', () => {
      clearTimeout(timer);
      clearInterval(heartbeat);
      for (const stream of pipes.values()) stream.destroy();
      if (stopped) return;
      if (!accepted && !retries) {
        reject(Error(capacity ? 'Relay at capacity. Try later or choose another relay.' :
          'Cannot reach a compatible Synvora Relay. Check the address and internet connection.'));
        return;
      }
      if (++retries > 9) return status('failed');
      status('reconnecting');
      retry = setTimeout(connect, Math.min(4000, 500 * retries));
    });
  }
  connect();
  return { ready, stop };
}

module.exports = { community, endpoint, defaultRelay, publish, RelayAgent };

