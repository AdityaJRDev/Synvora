const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { io } = require('socket.io-client');
const cp = require('node:child_process');
const { sqliteStore } = require('../config/db');
const { createHub } = require('../server');
const { importProject } = require('../project');
const git = require('../git');
const id = '1'.repeat(24);
const author = { author:'Lab Team',email:'lab@example.org',message:'First commit' };
const cli = (cwd,...args) => cp.execFileSync('git',args,{cwd,windowsHide:true,encoding:'utf8'}).trim();

function fixture(t,service = git) {
  const db = sqliteStore(':memory:');
  t.after(() => db.close());
  const dir = db.engineFile() + '.synvora-git/' + id;
  const project = importProject({ version:1,entries:['hello.js','space here.txt'].map(name => ({folder:false,path:name,code:name + '\n'})) });
  const opts = { db,id,user:{email:'This device'},desktop:true,live:()=>true,load:async()=>project,
    replace:async (seq,next,move) => { assert.equal(project.seq,seq); await move(); Object.assign(project,next); } };
  let state;
  async function ask(action,more={}) {
    const result = await service.execute({ ...opts,body:{...state,action,...more} });
    if (action === 'status') state = result;
    return result;
  }
  return { ask,db,dir,project,opts };
}

test('GitHub inputs accept only plain owner/repository names and HTTPS links', () => {
  assert.equal(git.github('https://github.com/Study/project.git/'),'Study/project');
  assert.equal(git.github('study/demo.1'),'study/demo.1');
  for (const value of ['https://user:token@github.com/org/repo','file:///tmp','git@github.com:org/repo',
    'https://github.com.example.com/test/repo','owner/repo?secret','../dir','owner/..','-v','o/a/b',null]) {
    assert.throws(() => git.github(value));
  }
});

test('selected files create real Git commits and stale snapshots, dirty switches and unmerged deletion are rejected', async t => {
  const { ask,dir,project } = fixture(t);
  await ask('init');
  const start = await ask('status');
  assert.equal(start.rows.length,2);
  await assert.rejects(ask('commit',{...author,paths:['not-in-project.txt']}));
  await ask('commit',{...author,paths:['hello.js']});
  assert.equal(cli(dir,'ls-tree','-r','--name-only','HEAD'),'hello.js');
  await assert.rejects(ask('commit',{...author,paths:['space here.txt']}),/changed/);
  let view = await ask('status');
  assert.equal(view.rows.length,1);
  await assert.rejects(ask('create',{target:'../bad'}));
  await ask('create',{target:'feat/readme'});
  await ask('status');
  await assert.rejects(ask('switch',{target:'main',confirm:true}),/Commit your changes/);
  await ask('commit',{...author,paths:['space here.txt']});
  view = await ask('status');
  assert.equal(view.rows.length,0);
  project.dbAccessRevision = 4;
  project.entries.push({ ...project.entries[0],id:require('node:crypto').randomUUID(),archive:require('node:crypto').randomUUID() });
  await ask('switch',{target:'main',confirm:true});
  assert.equal(project.dbAccessRevision,4);
  assert.equal(project.entries.filter(f=>f.archive).length,1);
  await ask('status');
  await assert.rejects(ask('delete',{target:'feat/readme',confirm:true}),/merged/);
  await ask('merge',{target:'feat/readme',confirm:true});
  await ask('status');
  await ask('delete',{target:'feat/readme',confirm:true});
  assert.deepEqual((await ask('status')).branches,['main']);
  project.entries[1].archive = require('node:crypto').randomUUID();
  assert.equal((await ask('status')).rows[0].kind,'Deleted');
  await ask('commit',{...author,paths:['space here.txt']});
  assert.equal(cli(dir,'ls-tree','-r','--name-only','HEAD'),'hello.js');
});

test('anonymous clone, fetch, pull and authorized push use real commits with an isolated local stand-in for GitHub', async t => {
  // Intercept just the test transport. Every object and ref operation runs in Git.
  const origin = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(),'synvora-git-test-')),'remote');
  t.after(() => fs.rmSync(path.dirname(origin),{recursive:true,force:true,maxRetries:3}));
  fs.mkdirSync(origin);
  cli(origin,'init','--template=','--initial-branch=main','.');
  cli(origin,'config','core.autocrlf','false');
  const record = () => {
    cli(origin,'add','--all');
    cli(origin,'-c','user.name=Teacher','-c','user.email=teacher@example.org','commit','-m','Update');
  };
  fs.writeFileSync(path.join(origin,'readme.md'),'Hello\n');
  fs.writeFileSync(path.join(origin,'.hidden'),'untouched');
  fs.writeFileSync(path.join(origin,'icon.png'),Buffer.from([0,1,2]));
  record();
  const original = cp.spawn;
  const requests = [];
  t.mock.method(cp,'spawn',(command,args,options) => {
    if (args.some(arg=>arg.startsWith('https://'))) {
      const url = 'https://github.com/study/demo.git';
      assert.ok(args.includes(url));
      requests.push(args.includes('credential.helper=manager'));
      args = args.map(arg => arg === url ? origin : arg);
      options.env.GIT_ALLOW_PROTOCOL = 'file';
      args.unshift('-c','protocol.file.allow=always');
    }
    return original(command,args,options);
  });
  const cached = require.cache[require.resolve('../git')];
  delete require.cache[require.resolve('../git')];
  const service = require('../git');
  require.cache[require.resolve('../git')] = cached;
  const { db,project,ask,opts } = fixture(t,service);
  const hidden = await service.clone({db,id,repo:'study/demo',authenticated:false,live:()=>true,
    create:async p=>Object.assign(project,p)});
  assert.equal(hidden,2);
  assert.deepEqual(project.entries.map(e=>e.path),['readme.md']);
  fs.writeFileSync(path.join(origin,'readme.md'),'Hello from class\n');
  record();
  await ask('status');
  await ask('fetch');
  let view = await ask('status');
  assert.equal(view.behind,1);
  await ask('pull',{target:'main',confirm:true});
  assert.equal(project.entries[0].code,'Hello from class\n');
  await ask('status');
  await ask('create',{target:'topic'});
  project.entries[0].code += 'One more line\n';
  await ask('status');
  const preview = await ask('diff',{path:'readme.md'});
  assert.ok(preview.lines.includes('+One more line'));
  await ask('commit',{...author,paths:['readme.md']});
  view = await ask('status');
  opts.desktop = false;
  await assert.rejects(ask('push',{authenticated:true,confirm:true}),/personal/);
  opts.desktop = true;
  await assert.rejects(ask('push',{authenticated:true}),/Confirm/);
  await ask('push',{authenticated:true,confirm:true});
  assert.deepEqual(requests,[false,false,false,true]);
  assert.equal(cli(origin,'rev-parse','topic'),view.head);
  assert.equal(cli(origin,'show','topic:.hidden'),'untouched');
  assert.equal(cli(origin,'show','topic:readme.md'),'Hello from class\nOne more line');
});

test('workspace members cannot read or operate the owner repository, and browser users cannot borrow host credentials', async t => {
  const hub = createHub({db:sqliteStore(':memory:')});
  hub.server.listen(0,'127.0.0.1');
  await once(hub.server,'listening');
  t.after(()=>hub.close());
  const base = 'http://127.0.0.1:' + hub.server.address().port;
  async function client(email) {
    let cookie = '';
    async function post(route,body,status) {
      const response = await fetch(base + '/api/' + route,{method:'POST',headers:{cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
      assert.equal(response.status,status);
      cookie ||= response.headers.get('set-cookie').split(';')[0];
      return response.json();
    }
    await post('register',{email,password:'temporary-password'},200);
    return { post,async open(workspace) {
      const socket = io(base,{auth:{workspace},forceNew:true,reconnection:false,extraHeaders:{cookie}});
      await once(socket,'connect');
      t.after(()=>socket.disconnect());
      return async body=>socket.timeout(10000).emitWithAck('git',body);
    }};
  }
  const owner = await client('owner@example.org'), peer = await client('peer@example.org');
  const { _id } = await owner.post('workspaces',{name:'Study'},201);
  await owner.post('workspaces/' + _id + '/members',{email:'peer@example.org'},200);
  const ask = await owner.open(_id), member = await peer.open(_id);
  await owner.post('git/clone',{repo:'example/sample',authenticated:true},403);
  assert.match((await member({action:'init'})).error,/owner/);
  assert.equal((await ask({action:'status'})).initialized,false);
  await ask({action:'init'});
  const state = await ask({action:'status'});
  assert.equal(state.initialized,true);
  assert.match((await member({action:'status'})).error,/owner/);
  assert.match((await ask({...state,action:'fetch',authenticated:true})).error,/personal/);
  const committed = await ask({...state,action:'commit',...author,paths:['main.js']});
  assert.match(committed.notice,/Committed/);
  const main = await ask({action:'status'});
  await ask({...main,action:'create',target:'class'});
  const branch = await ask({action:'status'});
  assert.equal(branch.branch,'class');
  const blocked = await ask({...branch,action:'switch',target:'main',confirm:true});
  assert.match(blocked.error,/Close other workspace sessions/);
  assert.equal((await ask({action:'status'})).branch,'class');
});
