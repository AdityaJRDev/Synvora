const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const { openVault } = require('../connection-vault');
const { sqliteStore } = require('../config/db');
const { createHub } = require('../server');
const { synchronizer } = require('../database-sync');

function record(id, extra = {}) {
  return { id, engine:'postgres', table:'local_' + id, interval:60, revision:0,
    source:{ schema:'public', name:'remote_' + id, endpoint:{ host:'example.invalid', port:5432 } },
    count:1, columns:['id'], keys:[0], twoWay:true, base:[['secret-cell']], ...extra };
}

test('Sync Center scopes metadata and controls to the owner, preserves opt-in and rejects stale settings', async t => {
  const db = sqliteStore(':memory:');
  const vaultKey = randomBytes(32).toString('base64');
  const hub = createHub({ db, vaultKey });
  hub.server.listen(0,'127.0.0.1');
  await once(hub.server,'listening');
  t.after(() => hub.close());
  const origin = 'http://127.0.0.1:' + hub.server.address().port;
  function client() {
    let cookie = '';
    return async (route, data, expected = 200) => {
      const response = await fetch(origin + '/api/' + route, {
        method:data === undefined ? 'GET' : 'POST', headers:{cookie, Origin:origin, 'Content-Type':'application/json'},
        body:JSON.stringify(data),
      });
      if (response.headers.has('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
      assert.equal(response.status, expected, route);
      return response.json();
    };
  }
  const owner = client(), member = client();
  const account = {email:'owner@example.org', password:'temporary-account'};
  const { id } = await owner('register',account);
  const { _id:workspace } = await owner('workspaces',{name:'Study'},201);
  await member('register',{email:'student@example.org',password:'member-password'});
  await owner('workspaces/' + workspace + '/members',{email:'student@example.org'});
  const vault = openVault(db.engineFile(),vaultKey);
  vault.scope(id,workspace,'postgres').save({
    endpoint:record('manual').source.endpoint,
    login:{database:'private-database', user:'private-user',password:'private-password'},
    links:[record('manual'),record('paused',{paused:true,autoStart:true}),record('blocked',{blocked:true,autoStart:true})],
  });
  vault.close();
  await owner('logout',{});
  await owner('sync-center',undefined,401);
  await owner('login',account);
  const center = async () => (await owner('sync-center')).links;
  const links = await center();
  assert.deepEqual(links.map(link => link.state), ['idle','paused','blocked']);
  assert.equal(links[0].autoStart,false);
  assert.doesNotMatch(JSON.stringify(links), /private-|secret-cell|example.invalid|token|password/);
  assert.deepEqual((await member('sync-center')).links,[]);
  const target = { workspace, linkId:'manual' };
  await member('sync-center',{...target,action:'stop',confirm:true},409);
  await owner('sync-center',{...target,action:'apply',confirm:true},409);
  await owner('sync-center',{...target,action:'stop'},409);
  const settings = { ...target,action:'configure',autoStart:true,interval:900,expectedInterval:60,expectedAutoStart:false };
  await owner('sync-center',{...settings,interval:2},409);
  await owner('sync-center',settings);
  await owner('sync-center',settings,409);
  const saved = (await center()).find(link => link.linkId === 'manual');
  assert.equal(saved.interval,900);
  assert.equal(saved.autoStart,true);
  assert.equal(saved.state,'idle');
  await owner('sync-center',{...target,action:'pause'});
  await owner('logout',{});
  await owner('login',account);
  assert.equal((await center()).find(link => link.linkId === 'manual').state,'paused');
  await owner('sync-center',{...target,action:'stop',confirm:true});
  assert.equal((await center()).length,2);
});

test('only opted-in links start at sign-in, duplicate sign-ins do not start a second worker', async t => {
  const attempts = [], blocked = [];
  const manager = {
    restore:() => [record('legacy'),record('eager',{autoStart:true}),record('paused',{autoStart:true,paused:true}),
      record('blocked',{autoStart:true,blocked:true})].map(link => ({ ...link,background:true })),
    async reopen(item) { attempts.push(item.id); return false; },
    update(item,remove,block) { if (block) blocked.push(item.id); },
  };
  const socket = { connected:true,data:{owner:true},emit() {} };
  let revision = 0;
  const sync = synchronizer({id:'one',manager,socket,running:new Set(),record() {},
    read:async () => ({dbAccessRevision:revision})});
  t.after(() => sync.stop());
  sync.restore('signin');
  sync.activate('signin');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(attempts,['eager']);
  assert.equal(sync.list().find(link => link.linkId === 'legacy').state,'idle');
  revision++;
  sync.activate('workspace');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(attempts,['eager']);
  assert.deepEqual(blocked,['legacy']);
  assert.equal(sync.list().find(link => link.linkId === 'legacy').state,'blocked');
  assert.ok((await sync.request({action:'resume',linkId:'legacy'})).error);
});
