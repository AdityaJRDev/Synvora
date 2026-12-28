const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { python } = require('../python');
const { populate, packageFiles } = require('../python-cache');
const catalog = require('../python-packages.json');
const { requirementsFile, changeRequirement, resolveRequirements } = require('../requirements.cjs');

function run(code, requirements) {
  const entries = [{ path: 'main.py', code }];
  if (requirements !== undefined) entries.push({ path: 'requirements.txt', code: requirements });
  return python(code, 'main.py', '', undefined, { entries });
}

test('resolve only active root requirements, normalize names, pin versions and preserve comments', () => {
  const file = { path: 'Requirements.txt', code: '# Tools\r\nSix == 1.17.0 # pinned\r\nsix\r\nmore_ITertools\r\n' };
  assert.equal(requirementsFile([{ ...file, archive: 'old' }, { path: 'app/requirements.txt' }, file]), file);
  const { packages } = resolveRequirements(file.code);
  assert.deepEqual([...packages.keys()], ['six', 'more-itertools']);
  const six = packages.get('six');
  const removed = changeRequirement(file.code, six);
  assert.equal(removed, '# Tools\r\n# pinned\r\nmore_ITertools\r\n');
  assert.equal(changeRequirement(removed, six), removed + 'six==1.17.0\r\n');
  assert.deepEqual([...resolveRequirements('markdown.it.py\npython-dateutil').packages.keys()],
    ['markdown-it-py', 'mdurl', 'python-dateutil', 'six']);
  for (const line of ['-r other.txt', 'https://example.org/x.whl', '../path', 'numpy', 'six>=1',
    'six[extra]', 'six==1.0', 'six; os_name == "nt"', 'six @ file:///tmp/x', '--index-url x']) {
    assert.match(resolveRequirements('six\n' + line).error, /requirements.txt line 2/);
  }
});

test('offline wheel cache reuses good files, rejects damaged bytes and repairs from local copies', async t => {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'synvora-wheels-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const source = path.resolve(__dirname, '../runtime/wheels');
  const offline = () => { throw new Error('Unexpected network request'); };
  await populate({ directory, source, download: offline });
  await populate({ directory, source: '', download: offline });
  const { packages } = resolveRequirements('six');
  const file = path.join(directory, path.basename(packages.get('six').url));
  await fs.writeFile(file, 'corrupted');
  await assert.rejects(packageFiles(packages, directory), /cache unavailable for six/);
  await assert.rejects(populate({ directory, source: '', download: async () => new Response('bad') }), /Checksum mismatch/);
  assert.equal(await fs.readFile(file, 'utf8'), 'corrupted');
  await populate({ directory, source, download: offline });
  assert.ok((await packageFiles(packages, directory)).some(f => f.path === 'site-packages/six.py'));
});

test('every catalog import runs in the sandbox with its declared dependencies alone', { timeout: 30000 }, async () => {
  for (const item of catalog) {
    const result = await run('import ' + item.module + '\nprint("ready")', item.name + '==' + item.version);
    assert.deepEqual(result, { ok: true, output: 'ready' }, item.name + ' ' + result.output);
  }
});

test('packages are read-only per project, resolve dependencies offline and fail before executing bad requirements', async () => {
  const code = [
    'from markdown_it import MarkdownIt',
    'from dateutil.parser import parse',
    'print(MarkdownIt().render("**Synvora**").strip(), parse("2026-02-13").year)',
  ].join('\n');
  assert.deepEqual(await run(code, 'markdown-it-py\npython_dateutil'), { ok: true, output: '<p><strong>Synvora</strong></p> 2026' });
  assert.match((await run(code)).output, /ModuleNotFoundError/);
  assert.match((await run(code, '')).output, /ModuleNotFoundError/);
  const rejected = await run('print("should never run")', 'six==0.0');
  assert.equal(rejected.ok, false);
  assert.match(rejected.output, /six==1.17.0/);
  assert.doesNotMatch(rejected.output, /should never run/);
  const write = await run('import six\nopen(six.__file__, "w").write("changed")', 'six');
  assert.equal(write.ok, false);
  assert.deepEqual(await run('import six\nprint(six.__version__)', 'six'), { ok: true, output: '1.17.0' });
});
