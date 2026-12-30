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
  fs.mkdirSync(path.join(origin,'reports'));
  fs.writeFileSync(path.join(origin,'.gitignore'),'*.txt\n!readme.txt\n');
  fs.writeFileSync(path.join(origin,'reports','.gitignore'),'*.csv\n!share.csv\n');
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
  assert.equal(hidden,4);
  assert.deepEqual(project.entries.map(e=>e.path),['readme.md']);
  const saved = project.entries;
  project.entries = saved.concat(importProject({version:1,entries:[
    {folder:true,path:'reports'},
    ...['reports/raw.csv','reports/share.csv','notes.txt','readme.txt'].map(path=>({folder:false,path,code:'sample'})),
  ]}).entries);
  const status = await ask('status');
  assert.deepEqual(status.ignored.sort(),['notes.txt','reports/raw.csv']);
  assert.deepEqual(status.rows.map(row=>row.path).sort(),['readme.txt','reports/share.csv']);
  await assert.rejects(ask('commit',{...author,paths:['reports/raw.csv']}),/Select/);
  project.entries = saved;
  fs.writeFileSync(path.join(origin,'readme.md'),'Hello from class\n');
  record();
  await ask('status');
  await ask('fetch');
  let view = await ask('status');
  assert.equal(view.behind,1);
  const remote = await ask('compare',{target:'main',source:'remote'});
  assert.equal(remote.kind,'forward');
  assert.equal(remote.tip,view.remote);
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
      return async (body,event='git')=>socket.timeout(10000).emitWithAck(event,body);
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
  const read = () => member({action:'read'},'branch-board');
  assert.equal((await read()).board,null);
  assert.match((await member({...main,action:'boardStart',confirm:true})).error,/owner/);
  await ask({...main,action:'boardStart',confirm:true});
  const { board } = await read();
  assert.equal(board.branch,'main');
  assert.equal(board.repo,undefined);
  const request = {id:board.id,action:'propose',message:'Add the map',target:'map',author:'host'};
  assert.ok((await member({...request,target:'../bad'},'branch-board')).error);
  assert.ok((await member(request,'branch-board')).ok);
  assert.ok((await member(request,'branch-board')).error);
  assert.equal((await read()).board.proposals[0].author,'peer@example.org');
  const decide = {...main,...request,action:'boardDecide',confirm:true,decision:'accept'};
  assert.match((await member(decide)).error,/owner/);
  assert.ok((await member(decide,'branch-board')).error);
  assert.ok((await ask({...decide,id:'outdated'})).error);
  assert.ok((await ask({...decide,confirm:false})).error);
  assert.ok((await ask({...decide,decision:'decline'})).notice);
  assert.ok((await ask(decide)).error);
  assert.ok((await ask({...main,action:'boardStop',id:'old',confirm:true})).error);
  assert.deepEqual((await ask({action:'status'})).branches,['main']);
  await ask({...main,action:'create',target:'class'});
  assert.equal((await read()).board,null);
  assert.ok((await member(request,'branch-board')).error);
  const branch = await ask({action:'status'});
  assert.equal(branch.branch,'class');
  const blocked = await ask({...branch,action:'switch',target:'main',confirm:true});
  assert.match(blocked.error,/Close other workspace sessions/);
  assert.equal((await ask({action:'status'})).branch,'class');
});

test('review recomputes a two-parent merge, accepts explicit resolutions and preserves other edits',async t => {
  const {ask,dir,project} = fixture(t);
  const file = project.entries[0], paths = project.entries.map(f=>f.path);
  await ask('init');
  await ask('status');
  await ask('commit',{...author,paths});
  await ask('status');
  await ask('create',{target:'feature'});
  file.code = 'from feature\n';
  project.entries[1].code = 'incoming update\n';
  await ask('status');
  await ask('commit',{...author,paths});
  const feature = await ask('status');
  await ask('switch',{target:'main',confirm:true});
  project.entries.find(f=>f.path === paths[0]).code = 'from main\n';
  await ask('status');
  await ask('commit',{...author,paths:[paths[0]]});
  const main = await ask('status');
  const compare = {target:'feature',source:'local'};
  const plan = await ask('compare',compare);
  assert.equal(plan.kind,'merge');
  assert.equal(plan.behind,1);
  assert.equal(plan.ahead,1);
  assert.deepEqual(plan.result.map(r=>r.kind),['Conflict','Modified']);
  const details = await ask('compareFile',{...compare,tip:plan.tip,path:paths[0]});
  assert.equal(details.original,'hello.js\n');
  assert.equal(details.current,'from main\n');
  assert.equal(details.incoming,'from feature\n');
  assert.match(details.draft,/<<<<<<</);
  const resolution = { ...compare,...author,tip:plan.tip,confirm:true,
    choices:[{path:paths[0],choice:'edit',text:'combined\n'}] };
  await assert.rejects(ask('integrate',{...resolution,tip:main.head}),/moved/);
  await assert.rejects(ask('integrate',{...resolution,choices:[]}),/every conflict/);
  await assert.rejects(ask('integrate',{...resolution,choices:[{path:paths[0],choice:'edit',text:details.draft}]}),/markers/);
  await assert.rejects(ask('integrate',{...resolution,choices:[{path:paths[1],choice:'current'}]}),/resolution/);
  assert.equal(cli(dir,'rev-parse','HEAD'),main.head);
  await ask('integrate',resolution);
  assert.equal(cli(dir,'log','-1','--format=%P'),main.head + ' ' + feature.head);
  assert.equal(cli(dir,'show','HEAD:hello.js'),'combined');
  assert.equal(cli(dir,'show','HEAD:space here.txt'),'incoming update');
  assert.deepEqual((await ask('status')).rows,[]);
});

test('ignore rules apply to new files only and branch changes preserve ignored workspace text',async t => {
  const {ask,dir,project} = fixture(t);
  await ask('init');
  await ask('status');
  await ask('ignore',{previous:'',rules:'*.txt\n*.js\n!hello.js'});
  const view = await ask('status');
  assert.deepEqual(view.ignored,['space here.txt']);
  assert.deepEqual(view.rows.map(row=>row.path),['hello.js']);
  await assert.rejects(ask('ignore',{previous:'',rules:''}),/changed/);
  await assert.rejects(ask('commit',{...author,paths:['space here.txt']}),/Select/);
  await ask('commit',{...author,paths:['hello.js']});
  await ask('status');
  await ask('create',{target:'other'});
  await ask('status');
  await ask('ignore',{previous:view.rules,rules:'*.txt\n*.js'});
  project.entries[0].code = 'changed';
  assert.equal((await ask('status')).rows[0].kind,'Modified');
  await ask('commit',{...author,paths:['hello.js']});
  await ask('status');
  await ask('switch',{target:'main',confirm:true});
  assert.equal(project.entries.find(f=>f.path === 'space here.txt').code,'space here.txt\n');
  assert.equal(cli(dir,'ls-tree','--name-only','HEAD'),'hello.js');
});

test('automatic three-way merge combines independent changes and can roll the ref back on a failed project save',async t => {
  const {ask,dir,project,opts} = fixture(t);
  const paths = project.entries.map(e=>e.path);
  await ask('init');
  await ask('status');
  await ask('commit',{...author,paths});
  await ask('status');
  await ask('create',{target:'class'});
  project.entries[1].code = 'new notes';
  await ask('status');
  await ask('commit',{...author,paths:[paths[1]]});
  await ask('status');
  await ask('switch',{target:'main',confirm:true});
  project.entries.find(e=>e.path === paths[0]).code = 'local code';
  await ask('status');
  await ask('commit',{...author,paths:[paths[0]]});
  const status = await ask('status');
  const plan = await ask('compare',{target:'class'});
  assert.equal(plan.differences.length,2);
  assert.deepEqual(plan.result.map(r=>r.path),[paths[1]]);
  const request = {target:plan.target,tip:plan.tip,confirm:true,choices:[],...author};
  const replace = opts.replace;
  opts.replace = async (seq,next,move,undo) => {
    await move();
    assert.notEqual(cli(dir,'rev-parse','HEAD'),status.head);
    await undo();
    throw Error('save failed');
  };
  await assert.rejects(ask('integrate',request),/save failed/);
  assert.equal(cli(dir,'rev-parse','HEAD'),status.head);
  opts.replace = replace;
  await ask('integrate',request);
  assert.equal(cli(dir,'show','HEAD:space here.txt'),'new notes');
  assert.equal(cli(dir,'show','HEAD:hello.js'),'local code');
});

test('a target branch cannot overwrite an ignored workspace file',async t => {
  const {ask,project,dir} = fixture(t);
  const paths = project.entries.map(e=>e.path);
  const extra = project.entries.pop();
  await ask('init');
  await ask('status');
  await ask('commit',{...author,paths:[paths[0]]});
  const main = await ask('status');
  await ask('create',{target:'published'});
  project.entries.push(extra);
  await ask('status');
  await ask('commit',{...author,paths:[paths[1]]});
  const tip = (await ask('status')).head;
  await ask('switch',{target:'main',confirm:true});
  await ask('status');
  await ask('ignore',{previous:'',rules:'*.txt'});
  project.entries.push({...extra,code:'local copy'});
  const status = await ask('status');
  assert.deepEqual(status.rows,[]);
  assert.deepEqual(status.ignored,[paths[1]]);
  await assert.rejects(ask('switch',{target:'published',confirm:true}),/ignored file overlaps/);
  await assert.rejects(ask('integrate',{target:'published',tip,confirm:true}),/ignored file overlaps/);
  assert.equal(cli(dir,'rev-parse','HEAD'),main.head);
  assert.equal(project.entries.at(-1).code,'local copy');
});

test('modify/delete conflicts require explicit acceptance of a deletion',async t => {
  const {ask,project,dir} = fixture(t);
  const paths = project.entries.map(e=>e.path);
  await ask('init');
  await ask('status');
  await ask('commit',{...author,paths});
  await ask('status');
  await ask('create',{target:'remove'});
  project.entries.pop();
  await ask('status');
  await ask('commit',{...author,paths:[paths[1]]});
  await ask('status');
  await ask('switch',{target:'main',confirm:true});
  project.entries.find(e=>e.path===paths[1]).code = 'edited';
  await ask('status');
  await ask('commit',{...author,paths:[paths[1]]});
  await ask('status');
  const target = 'remove';
  const {tip,result} = await ask('compare',{target});
  assert.equal(result[0].kind,'Conflict');
  const detail = await ask('compareFile',{target,tip,path:paths[1]});
  assert.equal(detail.current,'edited');
  assert.equal(detail.incoming,null);
  await assert.rejects(ask('integrate',{target,tip,choices:[],confirm:true,...author}),/every conflict/);
  assert.equal(cli(dir,'show','HEAD:space here.txt'),'edited');
  await ask('integrate',{target,tip,confirm:true,...author,choices:[{path:paths[1],choice:'incoming'}]});
  assert.equal(cli(dir,'ls-tree','--name-only','HEAD'),'hello.js');
  assert.equal(project.entries.length,1);
});
