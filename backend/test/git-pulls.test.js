const test = require('node:test');
const assert = require('node:assert/strict');
const { validBranch } = require('../git');
const { pulls } = require('../git-pulls');

const hash = 'a'.repeat(40), baseHash = 'b'.repeat(40);
function fixture() {
  const calls = [], root = 'repos/class/web/pulls';
  const pr = { number:4,title:'Improve navigation',user:{login:'sam'},state:'open',
    base:{ref:'main',sha:baseHash},head:{ref:'feature/menu',sha:hash},changed_files:1 };
  const state = { branch:'feature/menu', head:hash, refs:new Map([['main',baseHash],['feature/menu',hash]]) };
  const ctx = { repo:'class/web',state,personal:true,check:assert.ok,live:()=>true,remoteRef:name=>name,validBranch };
  const api = async (endpoint,options) => {
    calls.push({endpoint,...options});
    if (endpoint === 'user') return {login:'alex'};
    if (options.method !== 'GET') return { number:4,merged:true };
    if (endpoint.startsWith(root+'?')) return [pr];
    if (endpoint === root+'/4') return pr;
    if (endpoint.endsWith('/files?per_page=100')) return [{filename:'app.js',patch:'@@ -0,0 +1 @@\n+const menu = true'}];
    if (endpoint.endsWith('/reviews?per_page=100')) return [{state:'COMMENTED',user:{login:'jo'},body:'Looks good',secret:'omitted'}];
    if (endpoint.includes('/git/ref/heads/')) return {object:{sha:endpoint.endsWith('/main') ? baseHash : hash}};
    throw new Error(endpoint);
  };
  const call = (op,fields={},transport=api) => pulls({...ctx,body:{
    op,number:4,base:'main',account:'alex',authenticated:true,confirm:true,hash,baseHash,...fields,
  }},transport);
  return {call,calls,ctx,pr,api};
}

test('anonymous reads expose only selected GitHub fields and prevent desktop writes',async () => {
  const {call,calls,ctx} = fixture();
  ctx.personal = false;
  const list = await call('list',{authenticated:false});
  assert.equal(list.items[0].title,'Improve navigation');
  const details = await call('detail',{authenticated:false});
  assert.equal(details.files[0].path,'app.js');
  assert.equal(details.reviews[0].body,'Looks good');
  assert.equal(details.reviews[0].secret,undefined);
  for (const op of ['review','merge','invite','create']) {
    await assert.rejects(call(op,{authenticated:false}),/Confirm/);
    await assert.rejects(call(op),/personal/);
  }
  assert.ok(calls.every(c=>!c.signed && c.method==='GET' && c.endpoint.startsWith('repos/class/web/pulls')));
});

test('pull creation checks both fetched branch tips and sends only the requested fields',async () => {
  const {call,calls,ctx} = fixture();
  const fields = {title:'Menu',description:'Try the links',draft:true};
  await call('create',fields);
  assert.deepEqual(calls.at(-1),{endpoint:'repos/class/web/pulls',method:'POST',signed:true,
    payload:{title:'Menu',body:'Try the links',base:'main',head:'feature/menu',draft:true}});
  await assert.rejects(call('create',{...fields,baseHash:hash}),/branches changed/);
  ctx.state.refs.delete('feature/menu');
  await assert.rejects(call('create',fields),/push/);
  assert.equal(calls.filter(c=>c.method==='POST').length,1);
});

test('review, reviewer requests and merge use the displayed account, repository and commit',async () => {
  const {call,calls} = fixture();
  for (const event of ['COMMENT','APPROVE','REQUEST_CHANGES']) {
    await call('review',{event,message:'Test keyboard navigation'});
    assert.deepEqual(calls.at(-1).payload,{event,commit_id:hash,body:'Test keyboard navigation'});
    assert.equal(calls.at(-1).endpoint,'repos/class/web/pulls/4/reviews');
  }
  await call('invite',{reviewer:'jo'});
  assert.deepEqual(calls.at(-1).payload,{reviewers:['jo']});
  await call('merge');
  assert.deepEqual(calls.at(-1),{endpoint:'repos/class/web/pulls/4/merge',signed:true,method:'PUT',
    payload:{sha:hash,merge_method:'merge'}});
});

test('stale reviews, invalid inputs, account switches, self approvals and drafts never write',async () => {
  const {call,calls,pr,ctx} = fixture();
  for (const changes of [{confirm:false},{account:'someone'},{baseHash:hash},{hash:baseHash},{base:'moved'},{number:'../1'}])
    await assert.rejects(call('merge',changes));
  await assert.rejects(call('review',{event:'COMMENT',message:'  '}));
  await assert.rejects(call('invite',{reviewer:'@outside/user'}));
  pr.user.login='Alex';
  await assert.rejects(call('review',{event:'APPROVE',message:''}),/your own/);
  pr.draft=true;
  await assert.rejects(call('merge'),/draft/);
  ctx.live=()=>false;
  await assert.rejects(call('list'),/Session ended/);
  assert.ok(calls.every(c=>c.method==='GET'));
});

test('changed snapshots are discarded and GitHub errors never include private responses',async () => {
  const {call,api} = fixture();
  let moved = false;
  await assert.rejects(call('detail',{},async (...args)=>{
    const result = await api(...args);
    if (args[0].endsWith('/4')) {
      if (moved) return {...result,head:{sha:baseHash}};
      moved=true;
    }
    return result;
  }),/changed during review/);
  await assert.rejects(call('list',{},async()=>{throw new Error('private')}),
    err=>!err.message.includes('private') && /gh auth status/.test(err.message));
});

test('GitHub CLI adapter fixes the host, uses stdin for review text and omits environment tokens', async t => {
  const cp = require('node:child_process');
  const original = require.cache[require.resolve('../git-pulls')];
  const calls = [];
  t.mock.method(cp,'execFile',(file,args,options,cb)=>{
    const endpoint = args[5];
    const response = endpoint === 'user' ? {login:'alex'} : endpoint.endsWith('/4') ?
      {number:4,head:{sha:hash},base:{sha:baseHash,ref:'main'},user:{login:'jo'},state:'open'} : {};
    return {stdin:{on(){},end(data){
      calls.push({file,args,options,data});
      cb(null,JSON.stringify(response));
    }}};
  });
  delete require.cache[require.resolve('../git-pulls')];
  const service = require('../git-pulls');
  require.cache[require.resolve('../git-pulls')] = original;
  await service.pulls({...fixture().ctx,body:{op:'review',account:'alex',number:4,hash,baseHash,base:'main',
    message:'Review @local-file',event:'COMMENT',confirm:true,authenticated:true}});
  assert.equal(calls.length,3);
  const {file,args,options,data} = calls.at(-1);
  assert.equal(file,'gh');
  assert.deepEqual(args,['api','--hostname','github.com','--method','POST','repos/class/web/pulls/4/reviews','--input','-']);
  assert.equal(options.env.GITHUB_TOKEN,undefined);
  assert.equal(options.env.GH_TOKEN,undefined);
  assert.equal(JSON.parse(data).body,'Review @local-file');
});

test('a team board shows exactly one revalidated patch, rejects changes and keeps approval local',async () => {
  const { call,calls,ctx } = fixture();
  const board = ctx.board = require('../git-board').branchBoard(new Set());
  const { files } = await call('detail',{authenticated:false});
  const { path, patch } = files[0];
  const share = fields => call('board',{authenticated:false,path,patch,...fields});
  await assert.rejects(share({confirm:false}),/confirm/);
  await assert.rejects(share({patch:'forged'}),/unchanged/);
  await assert.rejects(share({hash:baseHash}),/changed/);
  await assert.rejects(share({path:'not-here'}),/unchanged/);
  assert.equal(board.handle({},{action:'read'}).board,null);
  await share({});
  const snapshot=board.handle({},{action:'read'});
  assert.deepEqual(snapshot.board.file,{path,number:4,tip:hash,baseHash});
  assert.equal(snapshot.patch.lines.join('\n'),patch);
  assert.ok(!JSON.stringify(snapshot).includes('class/web'));
  const feedback = { action:'feedback',id:snapshot.board.id,decision:'Approve',message:'Looks good' };
  assert.ok(board.handle({email:'peer'},feedback).ok);
  assert.ok(calls.every(c=>c.method==='GET' && !c.signed));
  board.leave();
  assert.ok(board.handle({email:'peer'},feedback).error);
});
