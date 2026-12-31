// All URLs are constructed here from the workspace's fixed GitHub repository.
// Only the personal desktop session may use gh. Credentials stay with gh.
const { execFile } = require('node:child_process');
const limit = 4 * 1024 * 1024;
const short = (value, size) => typeof value === 'string' ? value.slice(0,size) : '';
const login = user => short(user?.login,80) || 'deleted';
const sha = value => /^[0-9a-f]{40}$/.test(value);

function cli(endpoint, method, payload) {
  const args = ['api','--hostname','github.com','--method',method,endpoint];
  if (payload) args.push('--input','-');
  const keys = ['path','systemroot','windir','userprofile','appdata','localappdata','home','temp','tmp','pathext'];
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => keys.includes(key.toLowerCase())));
  Object.assign(env,{ GH_PROMPT_DISABLED:'1', GH_NO_UPDATE_NOTIFIER:'1', GH_NO_EXTENSION_UPDATE_NOTIFIER:'1' });
  return new Promise((resolve,reject) => {
    const child = execFile('gh',args,{ env, windowsHide:true, timeout:18000, maxBuffer:limit },(err,out) => {
      if (err) return reject(err);
      try { resolve(JSON.parse(out)); } catch { reject(new Error()); }
    });
    child.stdin.on('error',()=>{});
    child.stdin.end(payload && JSON.stringify(payload));
  });
}

async function request(endpoint, { signed, method, payload }) {
  if (signed) return cli(endpoint,method,payload);
  if (method !== 'GET') throw new Error();
  const response = await fetch('https://api.github.com/' + endpoint, {
    redirect:'error', signal:AbortSignal.timeout(18000),
    headers:{ Accept:'application/vnd.github+json', 'User-Agent':'Synvora' },
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(new Error(),{status:response.status});
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    if (length > limit) throw new Error();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

function summary(pr) {
  return { number:pr.number, title:short(pr.title,256), author:login(pr.user), draft:!!pr.draft,
    base:short(pr.base?.ref,255), branch:short(pr.head?.label || pr.head?.ref,350),
    baseHash:pr.base?.sha, hash:pr.head?.sha, state:pr.merged ? 'merged' : pr.state };
}

async function pulls({ repo, state, body, personal, check, live, remoteRef, validBranch, board }, api = request) {
  const signed = body.authenticated === true;
  const { op, number } = body;
  const write = ['create','review','invite','merge'].includes(op);
  check(repo,'Link a GitHub repository first.');
  check(!signed || personal,'Use the personal desktop session for GitHub CLI.');
  check(!write || (signed && personal && body.confirm === true),'Confirm this action in the personal desktop session.');
  const root = 'repos/' + repo + '/';
  async function send(endpoint,method = 'GET',payload) {
    check(live(),'Session ended. Check GitHub before retrying.');
    try { return await api(endpoint,{signed,method,payload}); }
    catch (err) {
      if (err.code === 'ENOENT') check(false,'Install GitHub CLI on the host, run gh auth login and restart Synvora.');
      if (method !== 'GET') check(false,'Could not confirm the change. Check GitHub before retrying. Verify permissions, review rules and branch status.');
      if (err.status === 403 || err.status === 429) check(false,'GitHub access or API rate limit reached. Wait before refreshing.');
      check(false,signed ? 'Check gh auth status, repository access and network connection.' :
        'Cannot read this public repository. Check GitHub access, the pull request number and your connection.');
    }
  }
  const text = (value,max,optional=false) => {
    check(typeof value === 'string' && value.length <= max && (optional || value.trim()),'Check the text and length.');
    return value.trim();
  };
  const account = signed ? (await send('user')).login : '';
  if (signed) check(account && (op === 'list' || account === body.account),'GitHub account changed. Reload pull requests.');
  const path = root + 'pulls';
  if (op === 'list') {
    const page = body.page ?? 1;
    check(Number.isSafeInteger(page) && page > 0 && page <= 1000,'Invalid page.');
    const rows = await send(path + '?state=open&per_page=20&page=' + page);
    return { account, items:rows.map(summary), page };
  }
  if (op === 'create') {
    const { branch, head, refs } = state;
    const base = body.base;
    check(validBranch(base) && base !== branch && head && refs.get(remoteRef(branch)) === head &&
      refs.has(remoteRef(base)), 'Fetch the target and push the current branch before opening a pull request.');
    const payload = { base, head:branch, title:text(body.title,180), body:text(body.description,6000,true), draft:body.draft === true };
    const remote = async name => (await send(root + 'git/ref/heads/' + name)).object?.sha;
    const [source,target] = await Promise.all([remote(branch),remote(base)]);
    check(source === head && target === refs.get(remoteRef(base)) && target === body.baseHash,
      'Remote branches changed. Fetch and check both branches again.');
    const result = await send(path,'POST',payload);
    return { notice:'Opened pull request #' + result.number + ' on ' + repo + '.', number:result.number };
  }
  check(Number.isSafeInteger(number) && number > 0 && number <= 2147483647,'Enter a pull request number.');
  const detail = path + '/' + number;
  const pr = await send(detail);
  const info = summary(pr);
  check(info.number === number && sha(info.hash) && sha(info.baseHash),'GitHub returned incomplete branch information.');
  if (op === 'detail' || op === 'board') {
    if (op === 'board') {
      check(body.confirm === true && state.head,'Commit first and confirm sharing this patch.');
      check(info.hash === body.hash && info.baseHash === body.baseHash && info.base === body.base,
        'Pull request changed. Reload and review again.');
    }
    const [files,reviews] = await Promise.all([send(detail + '/files?per_page=100'),
      op === 'board' ? [] : send(detail + '/reviews?per_page=100')]);
    const latest = summary(await send(detail));
    check(latest.hash === info.hash && latest.baseHash === info.baseHash && latest.state === info.state,
      'This pull request changed during review. Open it again.');
    let budget = 240000;
    const changed = files.map(file => {
      const patch = short(file.patch,Math.min(budget,64000));
      budget -= patch.length;
      return { path:short(file.filename,1024), before:short(file.previous_filename,1024),
        kind:file.status, add:file.additions, remove:file.deletions,
        patch, clipped:!patch || patch.length !== file.patch.length };
    });
    if (op === 'board') {
      // Only share the complete patch we just verified against GitHub. Do not
      // forward account, repository, author, review or private branch details.
      const file = changed.find(f=>f.path === body.path);
      check(file && !file.clipped && file.patch === body.patch && file.path.length < 1024,
        'Choose a complete and unchanged patch. Reload the pull request and review it again.');
      const patch = { lines:file.patch.split('\n'),clipped:false };
      check(patch.lines.length <= 2500 && Buffer.byteLength(JSON.stringify(patch)) <= 80000,
        'Choose a smaller text patch under 80 KB and 2,500 lines.');
      check(live(),'Session ended.');
      return board.open(state,{ meta:{path:file.path,number,tip:info.hash,baseHash:info.baseHash},patch });
    }
    return { ...info, description:short(pr.body,6000), files:changed, total:pr.changed_files,
      reviewers:(pr.requested_reviewers || []).map(login),
      reviews:reviews.map(row => ({ author:login(row.user), state:row.state, body:short(row.body,1600),
        hash:short(row.commit_id,40) })) };
  }
  check(write && info.state === 'open' && info.hash === body.hash && info.baseHash === body.baseHash &&
    info.base === body.base, 'Pull request changed or closed. Review the latest version before continuing.');
  if (op === 'invite') {
    const reviewer = text(body.reviewer,39);
    check(/^[a-z0-9][a-z0-9-]*$/i.test(reviewer) && reviewer.toLowerCase() !== info.author.toLowerCase(),'Choose another GitHub reviewer.');
    await send(detail + '/requested_reviewers','POST',{ reviewers:[reviewer] });
    return { notice:'Requested a review from @' + reviewer + '.' };
  }
  if (op === 'review') {
    const event = body.event;
    check(['APPROVE','REQUEST_CHANGES','COMMENT'].includes(event),'Select a review decision.');
    check(event === 'COMMENT' || account.toLowerCase() !== info.author.toLowerCase(),'You can only comment on your own pull request.');
    await send(detail + '/reviews','POST',{ commit_id:info.hash, event, body:text(body.message,6000,event === 'APPROVE') });
    return { notice:'Published your review on #' + number + ' at ' + info.hash.slice(0,8) + '.' };
  }
  check(!info.draft && pr.mergeable !== false,'Resolve conflicts or mark the draft ready on GitHub first.');
  const result = await send(detail + '/merge','PUT',{ sha:info.hash, merge_method:'merge' });
  check(result.merged === true,'GitHub did not merge the pull request. Check repository rules and required checks.');
  return { notice:'Merged #' + number + ' on GitHub. Fetch before updating your local branch.' };
}
module.exports = { pulls };
