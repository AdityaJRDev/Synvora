const { checkCode } = require('./project');

function changes(before, after, conflicts = new Set()) {
  const rows = [];
  for (const path of new Set([...before.tracked.keys(),...after.tracked.keys(),...conflicts])) {
    const a = before.tracked.get(path), b = after.tracked.get(path);
    const conflict = conflicts.has(path);
    if (!conflict && a?.hash === b?.hash && a?.mode === b?.mode) continue;
    rows.push({ path, kind:conflict ? 'Conflict' : !a ? 'Added' : !b ? 'Deleted' : 'Modified',
      hidden:before.hidden.has(path) || after.hidden.has(path), modeChanged:!!a && !!b && a.mode !== b.mode });
  }
  return rows.sort((a,b) => Number(conflicts.has(b.path)) - Number(conflicts.has(a.path)) || a.path.localeCompare(b.path));
}

// Reject structural conflicts and unrecognized messages. A missing stage can
// mean a deletion, while an absent ancestor is valid for concurrent additions.
function conflictPaths(fields, sides, check) {
  const unsupported = 'This merge needs external Git review. Only ordinary text conflicts are supported.';
  const paths = new Set();
  const reports = new Set();
  let index = 0;
  while (fields[index]) {
    const row = fields[index++].match(/^(100644|100755) ([a-f0-9]{40}) ([123])\t(.+)$/);
    check(row,unsupported);
    const [,mode,hash,stage,name] = row;
    const file = sides[Number(stage)-1].files.get(name);
    check(file && file.hash === hash && file.mode === mode,unsupported);
    paths.add(name);
  }
  index++;
  while (fields[index]) {
    const length = Number(fields[index++]);
    check(length === 1,unsupported);
    const name = fields[index++], type = fields[index++];
    index++; // localized human-readable message
    if (type === 'Auto-merging') continue;
    check(['CONFLICT (contents)','CONFLICT (add/add)','CONFLICT (modify/delete)'].includes(type)
      && paths.has(name),unsupported);
    reports.add(name);
  }
  check(paths.size && reports.size === paths.size,unsupported);
  for (const name of paths) {
    const modes = new Set(sides.map(side => side.files.get(name)?.mode).filter(Boolean));
    check(modes.size === 1 && sides.every(side => !side.hidden.has(name)),unsupported);
  }
  return paths;
}

async function review({ git, run, dir, check, tree, patch, writeCommit, head, tip, base, body }) {
  const { action, target } = body;
  check(action === 'compare' || body.tip === tip, 'The incoming branch moved. Compare it again.');
  const incoming = await tree(dir,git,tip);
  const [ahead,behind] = (await git(['rev-list','--left-right','--count',head + '...' + tip])).split(/\s+/).map(Number);
  let merged = incoming, ancestor, mergedId = tip, conflicts = new Set();
  const kind = !behind ? 'current' : !ahead ? 'forward' : 'merge';
  let blocked;
  if (kind === 'current') merged = base;
  if (kind === 'merge') {
    const common = await git(['merge-base','--all',head,tip],{allow:[0,1]});
    if (!common || common.includes('\n')) blocked = 'Merging requires one shared ancestor. Review these branches in external Git.';
    else {
      const { data, code } = await run(dir,['merge-tree','--write-tree','--messages','-z',head,tip],{allow:[0,1]});
      const [oid,...fields] = data.toString('utf8').split('\0');
      check(/^[0-9a-f]{40}$/.test(oid),'Git could not prepare a merge preview.');
      mergedId = oid;
      if (code === 1) {
        ancestor = await tree(dir,git,common);
        conflicts = conflictPaths(fields,[ancestor,base,incoming],check);
      }
      merged = await tree(dir,git,oid,conflicts);
    }
  }
  const differences = changes(base,incoming);
  const result = blocked ? [] : changes(base,merged,conflicts);
  if (action === 'compare') {
    return { kind,tip,target,source:body.source,ahead,behind,blocked,differences,result };
  }
  if (action === 'compareFile') {
    const name = body.path;
    const direct = body.direct === true;
    const row = (direct ? differences : result).find(item => item.path === name);
    check(row && !row.hidden, 'Choose a supported changed file.');
    const current = base.files.get(name)?.code;
    const other = incoming.files.get(name)?.code;
    if (!direct && conflicts.has(name)) {
      let draft;
      const raw = merged.tracked.get(name);
      if (raw && raw.size <= 256000) draft = (await git(['cat-file','blob',raw.hash],{raw:true})).toString('utf8');
      return { conflict:true, original:ancestor.files.get(name)?.code ?? null, current:current ?? null,
        incoming:other ?? null, draft:draft ?? current ?? other ?? '' };
    }
    return patch(dir,current ?? '',(direct ? other : merged.files.get(name)?.code) ?? '');
  }
  check(action === 'integrate' && body.confirm === true && !blocked && behind > 0,'Compare the branches before merging.');
  if (kind === 'forward') return { hash:tip, fast:true };
  const choices = body.choices;
  check(Array.isArray(choices) && choices.length === conflicts.size &&
    new Set(choices.map(item => item?.path)).size === choices.length,'Resolve every conflict before merging.');
  const updates = choices.map(item => {
    const name = item?.path;
    check(conflicts.has(name) && ['current','incoming','edit'].includes(item.choice),'Choose a resolution for each conflicting file.');
    const ours = base.files.get(name), theirs = incoming.files.get(name);
    const code = item.choice === 'edit' ? item.text : item.choice === 'current' ? ours?.code : theirs?.code;
    if (item.choice === 'edit') {
      checkCode(code);
      check(!/^(?:<{7,}|>{7,}|\|{7,}|={7,})(?:\s|$)/m.test(code),'Remove conflict markers before merging.');
    }
    return { name, mode:(ours || theirs).mode, code };
  });
  // Recompute the tree at apply time. No client-provided object IDs or paths
  // are passed to Git, and the active ref is changed only after validation.
  const hash = await writeCommit(dir,git,mergedId,updates,[head,tip],body);
  return { hash, fast:false };
}

module.exports = { review };
