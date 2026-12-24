// Run as a normal Linux user: node backend/test-support/routes.cjs
// All interfaces and route changes live inside temporary, disconnected namespaces.
const { execFileSync, fork } = require('node:child_process');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createHub } = require('../server');
const { sqliteStore } = require('../config/db');

async function wait(socket, name, ms = 20000) {
  try { return (await once(socket, name, { signal: AbortSignal.timeout(ms) }))[0]; }
  catch (error) { throw new Error('Waiting for ' + name + ' failed on PID ' + process.pid, { cause: error }); }
}
const ask = (socket, name, data = {}) => socket.timeout(10000).emitWithAck(name, data);
const children = [];

async function device() {
  const hub = createHub({ db: sqliteStore(':memory:') });
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  const url = 'http://127.0.0.1:' + hub.server.address().port;
  let cookie = '';
  async function post(route, data) {
    const res = await fetch(url + '/api/' + route, { method: 'POST', headers: { cookie,
      'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    assert.ok(res.ok);
    cookie ||= res.headers.get('set-cookie').split(';')[0];
    return res.json();
  }
  await post('register', { email: 'test@example.org', password: 'temporary-password' });
  return { post, close: () => hub.close(), open: auth => io(url, {
    auth, forceNew: true, reconnection: false, extraHeaders: { cookie },
  }) };
}

async function host(address) {
  for (let i = 0; i < 40 && !require('node:os').networkInterfaces().host0; i++)
    await new Promise(resolve => setTimeout(resolve, 100));
  const app = await device();
  const room = await app.post('workspaces', { name: 'Field trial', code: 'initial' });
  let owner;
  const control = (action, data = {}) => ask(owner, 'share-control', { action, ...data });
  async function share() {
    owner = app.open({ workspace: room._id });
    await wait(owner, 'connect');
    const { networks } = await control('options');
    assert.ok(networks.some(n => n.address === address), 'Test adapter missing');
    assert.deepEqual(await control('start', { address }), {});
    const { invitation } = await control('invite', { role: 'editor' });
    const request = wait(owner, 'share-state', 30000);
    process.send({ invitation });
    const pending = (await request).guests.find(g => g.status === 'pending');
    assert.ok(pending.check === await wait(process, 'message'));
    await control('approve', { id: pending.id });
  }
  await share();
  if (await wait(process, 'message', 125000) === 'reshare') {
    assert.equal(owner.connected, false, 'Host session should have disconnected');
    await share();
    assert.equal(await wait(process, 'message'), 'verify');
  }
  const state = await ask(owner, 'snapshot');
  assert.equal(state.project.entries[0].code, 'saved after interruption');
  assert.ok(state.messages.some(m => m.message === 'route verified'));
  assert.ok((await ask(owner, 'save', { fileId: 'main', revision: 0, code: 'stale' })).conflict);
  await control('stop');
  owner.disconnect();
  await app.close();
  process.disconnect();
}

async function endpoint(role) {
  const child = fork(__filename, [role], { execPath: 'unshare', execArgv: ['--net', process.execPath] });
  children.push(child);
  assert.equal(await wait(child, 'message'), 'ready');
  return child;
}

async function trial(routed) {
  const peer = await endpoint('host');
  const router = routed && await endpoint('router');
  const run = (target, ...args) => target
    ? execFileSync('nsenter', ['-t', String(target.pid), '-n', ...args])
    : execFileSync(args[0], args.slice(1));
  function adapter(target, name, ip) {
    run(target, 'ip', 'addr', 'add', ip + '/24', 'dev', name);
    run(target, 'ip', 'link', 'set', name, 'up');
  }
  const address = routed ? '100.64.2.2' : '10.30.0.2';
  run(peer, 'ip', 'link', 'set', 'lo', 'up');
  run(null, 'ip', 'link', 'add', 'guest0', 'index', '11', 'type', 'veth', 'peer', 'name', routed ? 'in0' : 'host0',
    'netns', String((router || peer).pid));
  adapter(null, 'guest0', routed ? '100.64.1.2' : '10.30.0.1');
  if (routed) {
    run(router, 'ip', 'link', 'add', 'out0', 'index', '12', 'type', 'veth', 'peer', 'name', 'host0', 'netns', String(peer.pid));
    adapter(router, 'in0', '100.64.1.1');
    adapter(router, 'out0', '100.64.2.1');
    run(router, 'sysctl', '-w', 'net.ipv4.ip_forward=1');
    for (const name of ['in0', 'out0']) run(router, 'tc', 'qdisc', 'add', 'dev', name, 'root', 'netem', 'delay', '40ms');
    run(null, 'ip', 'route', 'add', '100.64.2.0/24', 'via', '100.64.1.1');
  }
  adapter(peer, 'host0', address);
  if (routed) run(peer, 'ip', 'route', 'add', '100.64.1.0/24', 'via', '100.64.2.1');
  const app = await device();
  const ready = wait(peer, 'message');
  peer.send(address);
  const { invitation } = await ready;
  assert.ok(invitation);
  const connect = () => app.open({ invite: invitation, name: 'Student' });
  if (routed) {
    run(null, 'ip', 'route', 'add', 'unreachable', address + '/32');
    const blocked = connect();
    assert.match(await wait(blocked, 'team-ended'), /Cannot reach/);
    blocked.disconnect();
    run(null, 'ip', 'route', 'del', 'unreachable', address + '/32');
    console.log('Blocked route reported as unreachable. Restored isolated route.');
  }
  let guest = connect();
  async function pair() {
    const check = await wait(guest, 'team-waiting');
    const admitted = wait(guest, 'team-ready');
    peer.send(check);
    return (await admitted).user;
  }
  const user = await pair();
  const save = (revision, code) => ask(guest, 'save', { fileId: 'main', revision, code });
  assert.equal((await save(0, 'before')).revision, 1);
  if (routed) {
    console.log('Pausing the isolated host after the first acknowledged save.');
    const interrupted = wait(guest, 'team-reconnecting', 55000);
    peer.kill('SIGSTOP');
    const outcome = Promise.race([
      wait(guest, 'team-ready', 115000),
      wait(guest, 'team-ended', 115000).then(reason => ({ reason })),
    ]);
    try {
      await interrupted;
      console.log('Guest detected the heartbeat timeout.');
    } finally { peer.kill('SIGCONT'); }
    const resumed = await outcome;
    if (resumed.user) {
      assert.equal(resumed.user.id, user.id);
      console.log('The existing session resumed with the same identity.');
    } else {
      // A long pause can also time out the owner's own connection, which must end sharing.
      assert.match(resumed.reason, /fresh invite|new invite|stopped sharing/);
      assert.ok((await save(1, 'denied')).error);
      guest.disconnect();
      const fresh = wait(peer, 'message');
      peer.send('reshare');
      const { invitation: invite } = await fresh;
      assert.ok(invite && invite !== invitation);
      guest = app.open({ invite, name: 'Student' });
      assert.notEqual((await pair()).id, user.id);
      console.log('Owner session expired. Writes were denied until a new invitation was approved.');
    }
    assert.equal((await ask(guest, 'snapshot')).project.entries[0].code, 'before');
  }
  assert.equal((await save(1, 'saved after interruption')).revision, 2);
  await ask(guest, 'chat-message', { text: 'route verified' });
  const ended = wait(guest, 'team-ended');
  const exit = once(peer, 'exit');
  peer.send('verify');
  assert.match(await ended, /stopped|closed/);
  assert.equal((await exit)[0], 0);
  guest.disconnect();
  await app.close();
  console.log(routed ? 'PASS: separate routed subnets with 80 ms added round trip.' : 'PASS: same private subnet.');
}

async function run() {
  if (process.send) {
    const role = process.argv[2];
    process.send('ready');
    if (role === 'router') return process.on('message', () => {});
    return host(await wait(process, 'message'));
  }
  if (process.pid !== 1 || process.argv[2] !== '--isolated') {
    execFileSync('unshare', ['--user', '--map-root-user', '--net', '--mount', '--pid', '--fork', '--mount-proc',
      process.execPath, __filename, '--isolated'], { stdio: 'inherit', timeout: 220000 });
    return;
  }
  // Refuse to use an existing network. PID 1 exiting tears down all child namespaces.
  assert.deepEqual(Object.keys(require('node:os').networkInterfaces()), []);
  execFileSync('ip', ['link', 'set', 'lo', 'up']);
  try {
    await trial(false);
    await trial(true);
  } finally { for (const child of children) if (child.exitCode === null) child.kill('SIGKILL'); }
}
run().catch(error => { console.error(error.message, error.stack.split('\n').find(line => line.includes('routes.cjs:'))); process.exit(1); });
