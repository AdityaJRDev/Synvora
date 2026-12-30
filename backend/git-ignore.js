const fs = require('node:fs/promises');
const path = require('node:path');

// Only materialize ignore rules for validated project folders. No repository
// paths, symlinks or arbitrary blobs are checked out into the temporary tree.
async function exclusions({ dir, base, changes, git, scratch, check }) {
  const file = path.join(dir,'synvora-exclude');
  const rules = await fs.readFile(file,'utf8').catch(error => {
    if (error.code === 'ENOENT') return '';
    throw error;
  });
  const candidates = changes.filter(row => row.kind === 'Added' && !row.conflict).map(row => row.path);
  const paths = new Set();
  for (const name of candidates) {
    const parts = name.split('/');
    for (let i = 0; i < parts.length; i++) paths.add([...parts.slice(0,i),'.gitignore'].join('/'));
  }
  const patterns = [...paths].filter(name => ['100644','100755'].includes(base.tracked.get(name)?.mode));
  const ignored = [];
  if (candidates.length && (rules || patterns.length)) {
    await scratch(dir,async folder => {
      let bytes = 0;
      for (const name of patterns) {
        const {hash,size} = base.tracked.get(name);
        bytes += size;
        check(bytes <= 1024 * 1024, 'The repository ignore files exceed 1 MiB.');
        const dest = path.join(folder,name);
        await fs.mkdir(path.dirname(dest),{recursive:true});
        const raw = await git(['cat-file','blob',hash],{raw:true});
        check(!raw.includes(0) && raw.equals(Buffer.from(raw.toString('utf8'))), 'Git ignore rules must be UTF-8 text.');
        await fs.writeFile(dest,raw);
      }
      const result = await git(['--work-tree=' + folder,'-c','core.excludesFile=' + file,
        'check-ignore','--no-index','-z','--stdin'],{input:candidates.join('\0') + '\0',allow:[0,1]});
      ignored.push(...result.split('\0').filter(Boolean));
    });
  }
  const rows = changes.filter(row => !ignored.includes(row.path));
  async function save(body) {
    check(body.previous === rules, 'Ignore rules changed. Refresh Git before editing.');
    check(typeof body.rules === 'string' && body.rules.length <= 8192 && !body.rules.includes('\0'),
      'Use up to 8,192 characters of ignore rules.');
    await scratch(dir,async folder => {
      const next = path.join(folder,'patterns');
      await fs.writeFile(next,body.rules,{mode:0o600});
      await fs.rename(next,file);
    });
    return {notice:'Updated local Git ignore rules.'};
  }
  return {rules,ignored,rows,save};
}

module.exports = { exclusions };
