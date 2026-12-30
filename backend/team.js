const os = require('node:os');
const { isIPv4 } = require('node:net');
const https = require('node:https');
const { once } = require('node:events');
const { randomBytes, randomUUID, randomInt, X509Certificate, createHash } = require('node:crypto');
const { Server } = require('socket.io');
const { validate } = require('./project');
const { community, endpoint, defaultRelay, publish, RelayAgent } = require('./relay');

const secret = () => randomBytes(32).toString('base64url');
const verifier = value => createHash('sha256').update(value).digest('hex');
const tokenPattern = /^[\w-]{43}$/;
const capacity = 4;
const actions = ['branch-board', 'snapshot', 'save', 'project', 'chat-message', 'execute', 'database', 'stop-python', 'stop-run', 'live-edit', 'co-edit', 'history', 'present'];
const updates = ['branch-update', 'presence', 'saved', 'thinking', 'chat-message', 'command', 'output', 'tile-moved', 'live-edit', 'co-update', 'co-presence', 'presentation'];

function privateIP(ip) {
  if (typeof ip !== 'string' || !isIPv4(ip)) return false;
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
    || (a === 100 && b >= 64 && b <= 127);
}

function networks(loopback) {
  if (loopback) return [{ label: 'Local test', address: '127.0.0.1' }];
  return Object.entries(os.networkInterfaces()).flatMap(([label, list]) =>
    list.filter(n => !n.internal && privateIP(n.address)).map(({ address }) => ({ label, address })));
}

function parseInvite(value, loopback) {
  if (typeof value !== 'string' || value.length > 2500) throw Error();
  const [version, host, number, encoded, token, ...extra] = value.split('~');
  if (version === 'synvora7') {
    const relay = endpoint(host, loopback);
    if (extra.length || !tokenPattern.test(number) || !tokenPattern.test(token)) throw Error();
    const cert = new X509Certificate(Buffer.from(encoded, 'base64url'));
    if (!cert.checkIP('127.0.0.1') || !cert.verify(cert.publicKey)) throw Error();
    return { host: '127.0.0.1', port: 443, relay, room: number, cert, token };
  }
  const port = Number(number);
  if (version !== 'synvora6' || extra.length || !tokenPattern.test(token) ||
      !(loopback ? host === '127.0.0.1' : privateIP(host)) ||
      !Number.isInteger(port) || port < 1024 || port > 65535) throw Error();
  const cert = new X509Certificate(Buffer.from(encoded, 'base64url'));
  if (!cert.checkIP(host) || !cert.verify(cert.publicKey)) throw Error();
  return { host, port, cert, token };
}

// Only the initiating local owner socket controls this listener. Never expose the HTTP app.
function hostControls(owner, attach, loopback, sharing) {
  const guests = new Map();
  let server, remote, invite, expiry, bridge, relay, room, relayStatus, starting = false;
  const state = () => owner.emit('share-state', {
    session: server?.sessionId, address: server?.address()?.address, port: server?.address()?.port,
    relay, relayStatus,
    guests: [...guests.values()].map(({ id, name, role, status, check }) => ({ id, name, role, status, check })),
    expires: invite?.expires, role: invite?.role,
  });
  function invalidate() {
    clearTimeout(invite?.timer);
    invite = undefined;
  }
  function remove(guest, message) {
    clearTimeout(guest.timer);
    guests.delete(guest.id);
    guest.socket?.emit('team-ended', message);
    guest.socket?.disconnect(true);
    state();
  }
  function stop() {
    clearTimeout(expiry);
    const previous = bridge;
    bridge = relay = room = relayStatus = undefined;
    if (server || starting) sharing.delete(owner.data.id);
    invalidate();
    for (const guest of guests.values()) remove(guest, 'The host stopped sharing.');
    // Refuse new connections immediately, then allow the final WebSocket frames to drain.
    if (remote) {
      const closing = remote;
      closing.off('connection', request);
      server.close();
      setTimeout(() => closing.close(), 250).unref();
    }
    // Drain team-ended before closing the outer socket. Never dial a recycled port.
    if (previous) previous.stop();
    remote = server = undefined;
    state();
  }
  owner.once('disconnect', stop);

  function admit(guest) {
    clearTimeout(guest.timer);
    guest.status = 'online';
    delete guest.check;
    const socket = guest.socket;
    const user = { id: guest.id, email: guest.name + ' · Guest ' + guest.id.slice(0, 4) };
    socket.data = { user, id: owner.data.id, role: guest.role };
    attach(socket);
    socket.emit('team-ready', { name: owner.data.name, role: guest.role, user });
    state();
  }
  function request(socket) {
    const { name, token, resume } = socket.handshake.auth || {};
    socket.handshake.auth = {};
    const reject = () => {
      socket.emit('team-ended', 'Invalid or expired invite. Ask the host for a new one.');
      socket.disconnect(true);
    };
    if (typeof resume !== 'string' || !tokenPattern.test(resume)) return reject();
    const digest = verifier(resume);
    let guest = [...guests.values()].find(g => g.resume === digest);
    if (guest) {
      if (guest.status === 'pending') return reject();
      // A guest may detect a broken route before the host's heartbeat expires.
      const previous = guest.socket;
      guest.socket = socket;
      previous?.disconnect(true);
      admit(guest);
    } else {
      if (!invite || typeof token !== 'string' || verifier(token) !== invite.token || invite.expires <= Date.now() || guests.size >= capacity ||
          typeof name !== 'string' || !/^[\p{L}\p{M}\p{N} ._-]{1,32}$/u.test(name) || !name.trim()) return reject();
      guest = { name: name.trim(), id: randomUUID(), role: invite.role, socket, resume: digest, status: 'pending' };
      invalidate();
      guests.set(guest.id, guest);
      guest.timer = setTimeout(() => remove(guest, 'Approval timed out. Request another invite.'), 120000).unref();
      guest.check = String(randomInt(100000, 1000000));
      socket.emit('team-waiting', guest.check);
      state();
    }
    socket.once('disconnect', reason => {
      if (!guests.has(guest.id) || guest.socket !== socket) return;
      guest.socket = null;
      if (guest.status === 'pending' || reason === 'client namespace disconnect') return remove(guest);
      guest.status = 'offline';
      guest.timer = setTimeout(() => remove(guest), 90000).unref();
      state();
    });
  }

  owner.on('share-control', async (body, ack) => {
    if (typeof ack !== 'function') return;
    const { action, address, role, id } = body || {};
    const fail = error => ack({ error });
    if (action === 'options') return ack({ networks: networks(loopback), relay: defaultRelay(loopback), community });
    if (starting) return fail('Starting the team session. Try again in a moment.');
    if (action === 'start') {
      const internet = body.mode === 'internet';
      const bind = internet ? '127.0.0.1' : address;
      if (server || (!internet && !networks(loopback).some(n => n.address === address))) return fail('Choose an available private network.');
      if (sharing.has(owner.data.id)) return fail('Another window is already sharing this workspace.');
      if (internet) {
        try { relay = endpoint(body.relay, loopback); }
        catch { return fail('Use a secure relay address such as wss://relay.example.org.'); }
      }
      sharing.add(owner.data.id);
      starting = true;
      try {
        const { generate } = require('selfsigned');
        const identity = await generate([{ name: 'commonName', value: 'Synvora' }], {
          keyType: 'ec', algorithm: 'sha256', notBeforeDate: new Date(Date.now() - 300000),
          notAfterDate: new Date(Date.now() + 86400000),
          extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: bind }] }],
        });
        if (!owner.connected) return;
        server = https.createServer({ key: identity.private, cert: identity.cert, minVersion: 'TLSv1.3',
          handshakeTimeout: 6000 }, (_, res) => res.writeHead(404).end());
        server.maxConnections = 16;
        const attempts = new Map();
        remote = new Server(server, {
          serveClient: false, transports: ['websocket'], connectTimeout: 6000, maxHttpBufferSize: 512 * 1024,
          allowRequest: (req, done) => {
            const ip = req.socket.remoteAddress;
            const now = Date.now();
            const recent = (attempts.get(ip) || []).filter(time => now - time < 60000);
            if (req.headers.origin || recent.length >= 30) return done(null, false);
            if (attempts.size >= 256) attempts.delete(attempts.keys().next().value);
            attempts.set(ip, [...recent, now]);
            done(null, true);
          },
        });
        remote.on('connection', request);
        server.listen(0, bind);
        await once(server, 'listening');
        if (!owner.connected) return stop();
        if (!owner.connected) return stop();
        server.publicCert = new X509Certificate(identity.cert).raw.toString('base64url');
        server.sessionId = randomUUID();
        server.on('error', stop);
        if (internet) {
          room = secret();
          bridge = publish(relay, room, server.address().port, status => {
            if (status === 'failed') {
              owner.emit('relay-ended', 'Relay connection lost. Your project is local. Start sharing again for a fresh invite.');
              return stop();
            }
            relayStatus = status;
            state();
          });
          try { await bridge.ready; }
          catch (error) {
            stop();
            return fail(error.message);
          }
          if (!owner.connected) return stop();
          relayStatus = 'online';
        }
        expiry = setTimeout(stop, 8 * 3600000).unref();
      } catch {
        stop();
        return fail('Could not start sharing. Check your network and try again.');
      } finally { starting = false; }
    } else if (action === 'stop') stop();
    else if (!server) return fail('Start sharing first.');
    else if (action === 'invite') {
      if (!['editor', 'viewer'].includes(role) || guests.size >= capacity) return fail('Up to four guests can join.');
      invalidate();
      const token = secret();
      const { address, port } = server.address();
      invite = { role, token: verifier(token), expires: Date.now() + 600000,
        timer: setTimeout(() => { invalidate(); state(); }, 600000).unref() };
      state();
      const target = relay ? ['synvora7', relay, room] : ['synvora6', address, port];
      return ack({ invitation: [...target, server.publicCert, token].join('~') });
    } else if (action === 'cancel') invalidate();
    else {
      const guest = guests.get(id);
      if (!guest) return fail('This request is no longer active.');
      if (action === 'approve' && guest.status === 'pending') admit(guest);
      else if (action === 'remove') remove(guest, 'The host declined or removed your access.');
      else return fail('Invalid action.');
    }
    state();
    ack({});
  });
}

// The guest renderer keeps its existing loopback connection. Bridge only team operations.
function joinTeam(local, issuePreview, loopback) {
  const { invite, name } = local.handshake.auth;
  let target;
  try { target = parseInvite(invite, loopback); }
  catch { return local.emit('team-ended', 'Invalid invite. Paste the complete code from the host.'); }
  const { host, port, cert, token, relay, room } = target;
  const { io: connect } = require('socket.io-client');
  const peer = connect('https://' + host + ':' + port, {
    ...(relay ? { agent: new RelayAgent(relay, room) } : {}),
    transports: ['websocket'], forceNew: true, ca: cert.toString(), rejectUnauthorized: true,
    checkServerIdentity: (_, identity) => identity.raw.equals(cert.raw) ? undefined : Error('Host identity changed'),
    auth: { token, resume: secret(), name }, timeout: relay ? 15000 : 6000, reconnectionAttempts: 10, reconnectionDelayMax: 4000,
    maxPayload: 6 * 1024 * 1024,
  });
  let ready = false, joined = false, ended = false;
  function end(reason) {
    if (ended) return;
    ended = true;
    ready = false;
    peer.disconnect();
    local.emit('team-ended', reason);
  }
  local.once('disconnect', () => end('Left session.'));
  peer.on('team-ended', end);
  peer.on('team-waiting', check => local.emit('team-waiting', check));
  peer.on('team-ready', info => {
    joined = ready = true;
    local.emit('team-ready', info);
  });
  peer.on('disconnect', () => {
    ready = false;
    if (!ended && joined && peer.active) local.emit('team-reconnecting');
    else end('Session closed. Ask the host for a fresh invite.');
  });
  peer.on('connect_error', () => {
    if (!joined || !peer.active) end(relay ? 'Cannot reach or verify the host through this relay. Check the internet connection and ask for a fresh code.' :
      'Cannot reach or verify the host. Check Wi-Fi, VPN and firewall settings.');
  });
  peer.io.on('reconnect_failed', () => end('Connection lost. Request a new invite.'));
  for (const event of updates) peer.on(event, data => {
    if (event === 'saved') {
      try { validate(data.project); } catch { return end('Invalid project received.'); }
    }
    local.emit(event, data);
  });
  local.on('preview-session', async (body, ack) => {
    if (ready && typeof ack === 'function') ack(await issuePreview(body));
  });
  for (const event of actions) local.on(event, async (body, ack) => {
    if (typeof ack !== 'function') return;
    if (!ready || !peer.connected) return ack({ error: 'Waiting for the host.' });
    try {
      const response = await peer.timeout(event === 'database' && body?.action === 'import' ? 315000 : 15000).emitWithAck(event, body);
      if (response.project) validate(response.project);
      ack(response);
    } catch { ack({ error: 'No valid reply from the host. Check your connection.' }); }
  });
}

module.exports = { hostControls, joinTeam, privateIP, parseInvite };
