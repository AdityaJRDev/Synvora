const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomBytes } = require('node:crypto');
const { openVault } = require('../connection-vault');
const { manager } = require('../connection-manager');

const endpoint = { host:'127.0.0.1', port:5432, tls:false };
const login = { database:'sample', user:'reader', password:'temporary-login-value' };
const binding = { login, endpoint, name:'people', schema:'public', oid:'41', fields:[{n:'id'}] };
const encode = () => randomBytes(32).toString('base64');
function fixture(t) {
  const folder = fs.mkdtempSync(join(tmpdir(),'synvora-profiles-'));
  const library = join(folder, 'library.sqlite');
  const key = encode();
  let vault = openVault(library, key);
  t.after(() => { vault.close(); fs.rmSync(folder, { recursive:true, force:true, maxRetries:5 }); });
  return {
    get vault() { return vault; }, library,
    reopen(secret = key) { vault.close(); vault = openVault(library,secret); },
    manager(source, notify = () => {}) {
      return manager({ vault, id:'w', owner:'alice', openSource:() => source, notify });
    },
  };
}

test('vault requires a 32-byte key and scopes encrypted logins to owner, workspace, engine and library', t => {
  const f = fixture(t);
  assert.equal(openVault(f.library, 'short'), null);
  f.vault.scope('alice','w','mysql').save({ login });
  f.reopen();
  assert.ok(!fs.readFileSync(f.library + '.synvora-links').includes(login.password));
  assert.deepEqual(f.vault.scope('alice','w','mysql').load(), { login });
  for (const scope of [['bob','w','mysql'], ['alice','other','mysql'], ['alice','w','postgres']])
    assert.equal(f.vault.scope(...scope).load(), null);
  f.reopen(encode());
  assert.throws(() => f.vault.scope('alice','w','mysql').load());
  assert.deepEqual(f.manager().info().mysql, { locked:true });
  f.reopen();
  assert.deepEqual(f.vault.scope('alice','w','mysql').load(), { login });
  f.manager().forget('mysql');
  assert.equal(f.vault.scope('alice','w','mysql').load(), null);
});

test('saved profile reuse requires the same endpoint and explicit write permission', async t => {
  const f = fixture(t);
  const requests = [], notices = [];
  const source = { endpoint, request:async data => { requests.push(data); return { tables:[] }; } };
  const m = f.manager(source, data => notices.push(data));
  await m.connect(source, {engine:'postgres', remember:true, writable:true, ...login}, () => true);
  assert.equal(requests[0].writable, true);
  assert.ok(!JSON.stringify(notices).includes(login.password));
  const saved = {engine:'postgres', saved:true, password:'untrusted'};
  assert.ok((await m.connect({...source,endpoint:{...endpoint, port:3306}}, saved, () => true)).error);
  assert.equal(requests.length, 1);
  await m.connect(source, saved, () => true);
  assert.deepEqual(requests[1], { action:'connect', ...login, writable:false });
  assert.equal(m.info().postgres.links,0);
});

test('restore reconstructs the saved two-way baseline, with no live review token or stored write decision', async t => {
  const f = fixture(t);
  const source = { endpoint, request:async () => ({tables:[]}) };
  const m = f.manager(source);
  await m.connect(source, {engine:'postgres',remember:true,...login}, () => true);
  const item = { id:'l',engine:'postgres',interval:5,table:'copy',revision:1,columns:['id'],keys:[0],
    binding, base:new Map([['k',['private-baseline']]]),twoWay:true,background:true,plan:{token:'private-review'} };
  m.update(item,false,true);
  f.reopen();
  const [link] = f.manager(source).restore();
  assert.equal(link.blocked,true);
  assert.deepEqual(link.base,[['private-baseline']]);
  assert.equal(link.plan,undefined);
  assert.ok(!fs.readFileSync(f.library + '.synvora-links').includes('private-baseline'));
  const m2 = f.manager(source);
  m2.update(item,true);
  assert.deepEqual(m2.restore(),[]);
});

test('automatic reconnection checks the pinned host before login and rejects a replaced table', async t => {
  const f = fixture(t);
  let calls = 0;
  const source = {
    endpoint:{...endpoint,port:6432},
    binding:() => ({ ...binding, oid:'99' }),
    async request(body) {
      calls++;
      if (body.action === 'connect') {
        assert.equal(body.writable,false);
        return { tables:[{ name:'people',schema:'public',id:'99' }] };
      }
      return { view:{ preview:'fresh' } };
    },
  };
  const item = { engine:'postgres', binding, twoWay:false, controller:new AbortController() };
  const m = f.manager(source);
  await assert.rejects(m.reopen(item), /endpoint changed/);
  assert.equal(calls,0);
  source.endpoint = endpoint;
  await assert.rejects(m.reopen(item), /schema or permissions/);
  assert.equal(item.preview,undefined);
  assert.equal(calls,2);
});

test('a login that finishes after sign-out cannot persist a password', async t => {
  const f = fixture(t);
  let closed = false;
  const source = { endpoint, request:async () => ({tables:[]}), close:() => { closed = true; } };
  const m = f.manager(source);
  const reply = await m.connect(source,{engine:'postgres',remember:true,...login},() => false);
  assert.match(reply.error,/Session changed/);
  assert.equal(closed,true);
  assert.equal(m.info().postgres,null);
  assert.equal(f.vault.scope('alice','w','postgres').load(),null);
});
