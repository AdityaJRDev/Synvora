// Saved project text is the working tree. Remote files are never checked out,
// executed or used as filesystem paths. A private bare repo holds the Git objects.
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { checkPath, importProject, validate, ProjectError } = require('./project');

class GitError extends Error {}
function check(ok, message) { if (!ok) throw new GitError(message); }
function github(value) {
  const match = typeof value === 'string' && value.trim().match(/^(?:https:\/\/github\.com\/)?([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,100}?)\/?$/i);
  const name = match && match[2].replace(/\.git$/i, '');
  check(name && !/^\.{1,2}$/.test(name) && !name.endsWith('.git'), 'Enter owner/repository or a GitHub HTTPS URL without credentials.');
  return match[1] + '/' + name;
}
function validBranch(value) {
  return typeof value === 'string' && value.length <= 100 && value !== 'HEAD' &&
    value.split('/').every(part => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(part) &&
      !part.includes('..') && !part.endsWith('.') && !part.endsWith('.lock'));
}
const localRef = name => 'refs/heads/' + name;
const remoteRef = name => 'refs/remotes/origin/' + name;
const blobId = str => createHash('sha1').update('blob ' + Buffer.byteLength(str) + '\0').update(str).digest('hex');
const active = new Set();
const directory = (db, id) => {
  check(/^[a-f0-9]{24}$/.test(id), 'Invalid workspace.');
  return path.resolve(db.engineFile() + '.synvora-git', id);
};
const exists = file => fs.access(file).then(() => true, () => false);
const hostKeys = ['PATH','SystemRoot','WINDIR','SystemDrive','TEMP','TMP','HOME','USERPROFILE',
  'HOMEDRIVE','HOMEPATH','LOCALAPPDATA','APPDATA','ProgramFiles','ProgramData','COMSPEC','PATHEXT'];
function run(dir, args, { input, authenticated, network, allow = [0], extra, limit = 2048 * 1024 } = {}) {
  const env = Object.fromEntries(Object.entries(process.env)
    .filter(([key]) => hostKeys.some(allowed => allowed.toUpperCase() === key.toUpperCase())));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:process.platform === 'win32' ? 'NUL' : '/dev/null',
    GIT_ALLOW_PROTOCOL:'https', GIT_TERMINAL_PROMPT:'0', GIT_NO_REPLACE_OBJECTS:'1', LC_ALL:'C', ...extra });
  const flags = ['--git-dir=.', '-c','core.hooksPath=disabled-hooks', '-c','credential.helper=',
    '-c','http.followRedirects=false', '-c','fetch.fsckObjects=true', '-c','fetch.unpackLimit=1',
    '-c','gc.auto=0', '-c','core.autocrlf=false', '-c','protocol.allow=never', '-c','protocol.https.allow=always'];
  if (process.platform === 'win32' && !env.Path && !env.PATH) env.Path = process.env.PATH;
  if (authenticated && network) flags.push('-c','credential.helper=manager','-c','credential.gitHubAuthModes=browser');
  return new Promise((resolve, reject) => {
    const proc = spawn('git', flags.concat(args), { cwd:dir, env, windowsHide:true, shell:false });
    let size = 0, fault, stderr = '';
    const buffers = [];
    function stop(message) { fault = message; proc.kill(); }
    const timeout = setTimeout(() => stop('Git timed out. Refresh and check the branch before trying again.'), network ? 110000 : 20000);
    // A fetch streams a pack to disk. Reject large repositories even if Git
    // produces almost no console output.
    const watch = args[0] === 'fetch' && setInterval(async () => {
      try {
        const pack = path.join(dir,'objects','pack');
        let bytes = 0;
        for (const file of await fs.readdir(pack)) bytes += (await fs.stat(path.join(pack,file))).size;
        if (bytes > 128 * 1024 * 1024) stop('Choose a smaller repository (128 MiB packed history limit).');
      } catch { /* packs are renamed during fetch */ }
    }, 150);
    proc.stdout.on('data', data => {
      size += data.length;
      if (size > limit) stop('Git output is too large. Choose a smaller repository.');
      else buffers.push(data);
    });
    proc.stderr.on('data', data => { if (stderr.length < 4096) stderr += data; });
    proc.stdin.on('error', () => {});
    proc.on('error', () => { fault = 'Git unavailable. Install Git on the host and restart Synvora.'; });
    proc.on('close', code => {
      clearTimeout(timeout);
      clearInterval(watch);
      if (fault) return reject(new GitError(fault));
      if (allow.includes(code)) return resolve({ data:Buffer.concat(buffers), code });
      const msg = network ? (args[0] === 'push' ?
        'Push failed. Check GitHub access, branch protection and remote changes. Fetch before trying again.' :
        'GitHub unavailable. Check the repository, access, connection and Git installation.') :
        /cannot lock ref|already exists/.test(stderr) ? 'Branch conflict. Refresh and check the name.' :
          'Git could not complete this operation. Refresh and check the repository and disk space.';
      reject(new GitError(msg));
    });
    proc.stdin.end(input);
  });
}

async function repository(dir, task) {
  check(!active.has(dir), 'Another Git operation is in progress. Refresh when it finishes.');
  active.add(dir);
  const git = async (args, options) => {
    const { data } = await run(dir,args,options);
    return options?.raw ? data : data.toString('utf8').trimEnd();
  };
  try { return await task(git); }
  finally { active.delete(dir); }
}
async function init(dir, git) {
  await fs.mkdir(dir, { recursive:true, mode:0o700 });
  await git(['init','--bare','--template=','--initial-branch=main','.']);
}
async function heads(git) {
  const branch = await git(['symbolic-ref','--short','HEAD']);
  check(validBranch(branch), 'Unsupported branch name.');
  const refs = new Map();
  const rows = await git(['for-each-ref','--format=%(refname) %(objectname)','refs/heads','refs/remotes/origin']);
  for (const line of rows.split('\n').filter(Boolean)) {
    const [ref, sha] = line.split(' ');
    refs.set(ref, sha);
  }
  const names = prefix => [...refs.keys()].filter(ref => ref.startsWith(prefix)).map(ref => ref.slice(prefix.length)).filter(validBranch);
  return { branch, head:refs.get(localRef(branch)) || '', branches:names('refs/heads/'),
    remoteBranches:names('refs/remotes/origin/'), refs };
}
async function tree(dir, git, head, omit = new Set()) {
  const files = new Map(), hidden = new Set();
  const tracked = new Map();
  if (!head) return { files, hidden, tracked };
  const listing = await git(['ls-tree','-rlz',head]);
  const items = listing.split('\0').filter(Boolean);
  check(items.length <= 5000, 'Choose a repository with at most 5,000 tracked entries.');
  let bytes = 0;
  for (const row of items) {
    const [, mode, hash, size, name] = row.match(/^(\d+) \w+ ([0-9a-f]+) +([\d-]+)\t([\s\S]+)$/) || [];
    check(name, 'Unsupported Git tree.');
    tracked.set(name,{ mode,hash,size:Number(size) });
    if (omit.has(name)) continue;
    try {
      checkPath(name, false);
      if (!['100644','100755'].includes(mode) || Number(size) > 256000) throw new ProjectError();
    } catch { hidden.add(name); continue; }
    bytes += Number(size);
    files.set(name, { mode, hash, size:Number(size) });
  }
  check(files.size <= 100 && bytes <= 512000, 'Choose a smaller project. Supported source files must fit 100 entries and 512 KB.');
  if (files.size) {
    const input = [...files.values()].map(f => f.hash + '\n').join('');
    const { data } = await run(dir, ['cat-file','--batch'], { input });
    let offset = 0;
    for (const [name,file] of files) {
      const start = data.indexOf(10, offset) + 1;
      check(start && data.toString('ascii',offset,start - 1) === file.hash + ' blob ' + file.size, 'Invalid Git object.');
      offset = start + file.size + 1;
      const raw = data.subarray(start,offset - 1);
      file.code = raw.toString('utf8');
      if (file.code.length > 64000 || file.code.includes('\0') || !raw.equals(Buffer.from(file.code))) {
        hidden.add(name);
        files.delete(name);
      }
    }
  }
  return { files, hidden, tracked };
}
function toProject({ files, tracked }, current, ignored = []) {
  if (ignored.length) {
    files = new Map(files);
    for (const name of ignored) {
      const lower = name.toLowerCase();
      check(![...tracked.keys()].some(key => {
        const other = key.toLowerCase();
        return other === lower || lower.startsWith(other + '/') || other.startsWith(lower + '/');
      }), 'An ignored file overlaps the destination. Rename it before continuing.');
      files.set(name,current.entries.find(e => !e.archive && e.path === name));
    }
  }
  check(files.size, 'This branch has no supported UTF-8 project files.');
  const folders = new Set(), entries = [];
  for (const [name, file] of files) {
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0,i).join('/'));
    entries.push({ path:name, folder:false, code:file.code });
  }
  for (const folder of folders) entries.push({ path:folder, folder:true });
  const project = importProject({ version:1, entries });
  if (!current) return project;
  const seq = Math.max(current.seq,...current.entries.map(e => e.revision)) + 1;
  for (const entry of project.entries) {
    const old = current.entries.find(e => !e.archive && entry.folder === e.folder && e.path === entry.path);
    if (old) entry.id = old.id;
    entry.revision = seq;
  }
  return validate({ ...current, seq, entries:project.entries.concat(current.entries.filter(e => e.archive)) });
}
function changes(base, project) {
  const files = new Map(project.entries.filter(e => !e.folder && !e.archive).map(e => [e.path,e.code]));
  const diff = [];
  for (const name of new Set([...files.keys(), ...base.files.keys()])) {
    const before = base.files.get(name), after = files.get(name);
    if (before?.code === after) continue;
    const conflict = [...base.hidden].some(p => p === name || p.startsWith(name + '/') || name.startsWith(p + '/'));
    diff.push({ path:name, kind:!before ? 'Added' : after === undefined ? 'Deleted' : 'Modified', conflict });
  }
  return diff;
}

async function scratch(dir, task) {
  const folder = await fs.mkdtemp(path.join(dir,'stage-'));
  try { return await task(folder); }
  finally { await fs.rm(folder,{ recursive:true,force:true,maxRetries:3 }); }
}
async function preview(dir, row, base, project) {
  check(row, 'Choose a changed file.');
  const old = base.files.get(row.path)?.code || '';
  const next = project.entries.find(f => !f.archive && !f.folder && f.path === row.path)?.code || '';
  return patch(dir,old,next);
}
async function patch(dir,old,next) {
  return scratch(dir, async folder => {
    const left = path.join(folder,'before'), right = path.join(folder,'after');
    await Promise.all([fs.writeFile(left,old),fs.writeFile(right,next)]);
    const patch = (await run(dir,['diff','--no-index','--text','--no-ext-diff','--no-textconv','--no-color','--',left,right],{allow:[0,1]})).data.toString('utf8').replace(/\n$/, '');
    const lines = patch.split('\n').slice(4);
    return { lines:lines.slice(0,2500), clipped:lines.length > 2500 };
  });
}
async function commit(dir, git, state, base, project, rows, body, live) {
  const { paths } = body;
  check(Array.isArray(paths) && paths.length && paths.length <= 100 && new Set(paths).size === paths.length &&
    paths.every(p => rows.some(r => r.path === p && !r.conflict)), 'Select changed files that do not overlap unsupported paths.');
  const updates = paths.map(name => {
    const old = base.files.get(name);
    const file = project.entries.find(e => !e.archive && !e.folder && e.path === name);
    return { name, mode:old?.mode || '100644', code:file?.code };
  });
  // Git may replace file/directory conflicts while updating an index. Never
  // silently drop an unselected tracked path during a partial commit.
  const proposed = new Map(base.files);
  for (const {name,code} of updates) {
    if (code === undefined) proposed.delete(name);
    else proposed.set(name,{ code });
  }
  check(proposed.size, 'Keep at least one source file in the commit.');
  toProject({files:proposed});
  const hash = await writeCommit(dir,git,state.head,updates,state.head ? [state.head] : [],body);
  check(live(), 'Session ended before the commit.');
  await git(['update-ref',localRef(state.branch),hash,state.head || '0'.repeat(40)]);
  return { notice:'Committed ' + hash.slice(0,8) + ' on ' + state.branch + '.' };
}

async function writeCommit(dir,git,from,updates,parents,{message,author,email}) {
  check(typeof message === 'string' && message.trim() && message.length <= 240 && !/[\x00-\x1f]/.test(message), 'Enter a short commit message.');
  check(typeof author === 'string' && /^[^<>\x00-\x1f]{1,80}$/.test(author) && author.trim() &&
    typeof email === 'string' && /^[^\s<>@\x00-\x1f]+@[^\s<>@\x00-\x1f]+$/.test(email) && email.length <= 254,
  'Enter a valid Git author name and email.');
  return scratch(dir, async folder => {
    const extra = { GIT_INDEX_FILE:path.join(folder,'index'), GIT_AUTHOR_NAME:author.trim(), GIT_AUTHOR_EMAIL:email,
      GIT_COMMITTER_NAME:author.trim(), GIT_COMMITTER_EMAIL:email };
    await git(['read-tree',from || '--empty'],{ extra });
    const written = updates.filter(r => r.code !== undefined);
    if (written.length) {
      const names = await Promise.all(written.map(async (item,i) => {
        const file = path.join(folder,'blob-' + i);
        await fs.writeFile(file,item.code);
        return path.relative(dir,file).split(path.sep).join('/');
      }));
      const hashes = await git(['hash-object','-w','--no-filters','--stdin-paths'],{input:names.join('\n') + '\n'});
      check(hashes.split('\n').every((hash,i) => hash === blobId(written[i].code)), 'Cannot prepare these files.');
    }
    const remove = updates.filter(r => r.code === undefined).map(r => '0 ' + '0'.repeat(40) + '\t' + r.name + '\0');
    const add = written.map(r => r.mode + ' ' + blobId(r.code) + '\t' + r.name + '\0');
    await git(['update-index','-z','--index-info'],{ input:remove.concat(add).join(''),extra });
    const tree = await git(['write-tree'],{ extra });
    return git(['commit-tree',tree,...parents.flatMap(sha => ['-p',sha])],{ extra,input:message.trim() + '\n' });
  });
}

const url = repo => 'https://github.com/' + github(repo) + '.git';
async function fetchGitHub(git, repo, authenticated) {
  await git(['fetch','--no-tags','--no-recurse-submodules','--prune','--atomic',url(repo),
    '+refs/heads/*:refs/remotes/origin/*'],{ network:true,authenticated });
}
async function clone({ db, id, repo, authenticated, create, live }) {
  const dir = directory(db,id);
  repo = github(repo);
  return repository(dir,async git => {
    check(!await exists(dir), 'Choose a new workspace.');
    try {
      await init(dir,git);
      const ref = await git(['ls-remote','--symref',url(repo),'HEAD'],{ network:true,authenticated });
      const branch = ref.match(/^ref: refs\/heads\/([^\t]+)\tHEAD/m)?.[1];
      check(validBranch(branch), 'Choose a nonempty GitHub repository with a supported default branch.');
      await fetchGitHub(git,repo,authenticated);
      const head = (await heads(git)).refs.get(remoteRef(branch));
      check(head, 'The default branch changed. Clone again.');
      const base = await tree(dir,git,head);
      const project = toProject(base);
      await git(['update-ref',localRef(branch),head]);
      await git(['symbolic-ref','HEAD',localRef(branch)]);
      await fs.writeFile(path.join(dir,'github-repository'),repo);
      check(live(), 'Sign in again to clone.');
      await create(project);
      return base.hidden.size;
    } catch (err) {
      await fs.rm(dir,{ recursive:true,force:true,maxRetries:3 });
      throw err;
    }
  });
}
async function execute({ db, id, body, desktop, user, live, load, replace, board }) {
  const dir = directory(db,id);
  const { action, target } = body;
  const personal = desktop && user.email === 'This device';
  const authenticated = body.authenticated === true;
  check(!authenticated || personal, 'Use the personal Windows desktop session for GitHub sign-in.');
  return repository(dir,async git => {
    if (!await exists(path.join(dir,'HEAD'))) {
      if (action === 'status') return { initialized:false, personal };
      check(action === 'init', 'Initialize Git first.');
      await init(dir,git);
      return { notice:'Repository initialized. Select files for your first commit.' };
    }
    const state = await heads(git);
    const { branch, head, branches, remoteBranches, refs } = state;
    const address = path.join(dir,'github-repository');
    const repo = await exists(address) ? github(await fs.readFile(address,'utf8')) : '';
    const project = await load();
    const base = await tree(dir,git,head);
    const { rules, ignored, rows, save } = await require('./git-ignore').exclusions({
      dir,base,changes:changes(base,project),git,scratch,check,
    });
    if (action === 'status') {
      const log = head ? await git(['log', '-15','--format=%H%x00%an%x00%at%x00%s',head]) : '';
      const history = log ? log.split('\n').map(line => {
        const [hash, author, date, message] = line.split('\0');
        return { hash, author:author.slice(0,80), date:Number(date), message:message?.slice(0,240) };
      }) : [];
      const remote = refs.get(remoteRef(branch));
      let ahead = 0, behind = 0;
      if (head && remote) [ahead,behind] = (await git(['rev-list','--left-right','--count',head + '...' + remote])).split(/\s+/).map(Number);
      return { initialized:true, branch, head, seq:project.seq, branches, remoteBranches, remote, repo, ahead, behind,
        remoteTips:Object.fromEntries(remoteBranches.map(name=>[name,refs.get(remoteRef(name))])),
        rows, rules, ignored, hidden:base.hidden.size, history, personal };
    }
    check(live() && body.head === head && body.branch === branch && body.seq === project.seq && body.repo === repo,
      'Project or branch changed. Refresh Git and review again.');
    if (action === 'pulls') return require('./git-pulls').pulls({ repo,state,body,personal,check,live,remoteRef,validBranch,board });
    if (action === 'boardStop') {
      board.close(body,check);
      return { notice:'Branch board closed.' };
    }
    if (action === 'boardStart') {
      check(head && body.confirm === true,'Commit first and confirm sharing.');
      if (!body.path) return board.open(state);
      const tip = refs.get(body.source === 'remote' ? remoteRef(target) : localRef(target));
      check(validBranch(target) && tip && tip === body.tip,'Branch changed. Compare again.');
      const diff = await require('./git-merge').review({
        git,run,dir,check,tree,patch,head,tip,base,body:{ ...body,action:'compareFile',direct:true },
      });
      check(!diff.clipped && diff.lines.length && Buffer.byteLength(JSON.stringify(diff)) <= 80000,
        'Choose a nonempty text difference under 80 KB and 2,500 lines.');
      check(live(),'Session ended.');
      return board.open(state,{ meta:{ path:body.path, target, tip, remote:body.source === 'remote' }, patch:diff });
    }
    if (action === 'ignore') return save(body);
    if (action === 'diff') return preview(dir,rows.find(row => row.path === body.path),base,project);
    if (action === 'commit') return commit(dir,git,state,base,project,rows,body,live);
    if (action === 'connect') {
      check(!repo && body.confirm === true, 'Only one GitHub destination is supported.');
      const name = github(body.destination);
      await fs.writeFile(address,name,{ flag:'wx' });
      return { notice:'Linked ' + name + '. Fetch to check its branches.' };
    }
    if (action === 'fetch') {
      check(repo, 'Connect GitHub first.');
      await fetchGitHub(git,repo,authenticated);
      return { notice:'Fetched GitHub branches. Your project is unchanged.' };
    }
    check(head, 'Make a first commit before managing branches.');
    if (action === 'push') {
      check(personal && repo && authenticated && body.confirm === true, 'Confirm the destination in your personal desktop session.');
      await git(['push','--no-recurse-submodules',url(repo),head + ':' + localRef(branch)],{ network:true,authenticated });
      await git(['update-ref',remoteRef(branch),head]);
      return { notice:'Pushed ' + head.slice(0,8) + ' to ' + repo + '/' + branch + '.' };
    }
    check(validBranch(target), 'Use letters, numbers, hyphens, underscores, dots or slashes for a branch.');
    if (action === 'boardDecide') {
      return board.decide({ body,state,check,create:async () => {
        check(!refs.has(localRef(target)) && !refs.has(remoteRef(target)), 'Branch already exists.');
        await git(['check-ref-format',localRef(target)]);
        check(live(),'Session ended.');
        await git(['update-ref',localRef(target),head,'0'.repeat(40)]);
      } });
    }
    if (action === 'create') {
      check(!refs.has(localRef(target)) && !refs.has(remoteRef(target)), 'Branch already exists.');
      await git(['check-ref-format',localRef(target)]);
      await git(['update-ref',localRef(target),head,'0'.repeat(40)]);
      await git(['symbolic-ref','HEAD',localRef(target)]);
      return { notice:'Created ' + target + '. Your saved edits came with you.' };
    }
    if (['compare','compareFile','integrate'].includes(action)) {
      const fromRemote = body.source === 'remote';
      const tip = refs.get(fromRemote ? remoteRef(target) : localRef(target));
      check(tip && (fromRemote || target !== branch),'Refresh and select another branch.');
      const applying = action === 'integrate';
      if (applying) check(!rows.length,'Commit your changes before merging.');
      const result = await require('./git-merge').review({
        git,run,dir,check,tree,patch,writeCommit,head,tip,base,body,
      });
      if (!applying) return result;
      const next = toProject(await tree(dir,git,result.hash),project,ignored);
      check(live(),'Session ended. Refresh Git.');
      const advance = (from,to) => git(['update-ref',localRef(branch),to,from]);
      await replace(project.seq,next,() => advance(head,result.hash),() => advance(result.hash,head));
      return { project:next, restored:true, notice:result.fast ? 'Fast-forwarded ' + branch + '.' :
        'Merged ' + target + ' into ' + branch + ' · ' + result.hash.slice(0,8) };
    }
    const pull = action === 'pull';
    const local = refs.get(localRef(target)), other = refs.get(remoteRef(target));
    const tip = pull ? other : local || other;
    check(tip && (pull ? target === branch && tip === body.remote : branch !== target), 'Refresh and choose a different branch.');
    const ancestor = async (a,b) => (await run(dir,['merge-base','--is-ancestor',a,b],{allow:[0,1]})).code === 0;
    if (action === 'delete') {
      check(body.confirm === true && local && await ancestor(local,head), 'Only merged local branches can be deleted.');
      await git(['update-ref','-d',localRef(target),local]);
      return { notice:'Deleted local branch ' + target + '.' };
    }
    check(['switch','merge','pull'].includes(action) && body.confirm === true, 'Confirm the branch change.');
    check(!rows.length, 'Commit your changes before switching or merging.');
    const switching = action === 'switch';
    if (!switching) {
      check(await ancestor(head,tip), 'Branches have diverged. Merge them on GitHub, then fetch again.');
    }
    const next = toProject(await tree(dir,git,tip),project,ignored);
    const move = async () => {
      if (switching) {
        if (!local) await git(['update-ref',localRef(target),tip,'0'.repeat(40)]);
        await git(['symbolic-ref','HEAD',localRef(target)]);
      } else await git(['update-ref',localRef(branch),tip,head]);
    };
    const undo = () => switching ? git(['symbolic-ref','HEAD',localRef(branch)]) : git(['update-ref',localRef(branch),head,tip]);
    await replace(project.seq,next,move,undo);
    return { notice:switching ? 'Switched to ' + target + '.' : 'Fast-forwarded ' + branch + '.', project:next, restored:true };
  });
}
function failure(error) {
  return { error:error instanceof GitError || error instanceof ProjectError ? error.message : 'Git operation failed. Refresh and check local storage.' };
}
module.exports = { execute, clone, failure, github, validBranch };
