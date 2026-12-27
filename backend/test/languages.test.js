const test = require('node:test');
const assert = require('node:assert/strict');
const names = require('../languages.json');
const { importProject, ProjectError } = require('../project');
const { javascript } = require('../runner');

test('supported source extensions round-trip and path restrictions still apply', () => {
  const entry = path => ({ path, folder: false, code: 'Example' });
  const entries = Object.keys(names).map(ext => entry('Course.' + ext.toUpperCase()));
  const project = importProject({ version: 1, entries });
  assert.deepEqual(project.entries.map(f => entry(f.path)), entries);
  for (const path of ['.env', 'a.env', 'file.constructor', 'a.exe', 'a.py.bat', '../a.rs', 'NUL.ts', 'ts']) {
    assert.throws(() => importProject({ version: 1, entries: [entry(path)] }), ProjectError);
  }
});

test('TypeScript strips annotations and runs only inside QuickJS', async () => {
  const run = source => javascript(source, false, false, true);
  const result = await run('interface Item { n: number }\nconst a: Item = { n: 7 }; console.log(a.n * 6, typeof process, typeof require, typeof fetch)');
  assert.deepEqual(result, { ok: true, output: '42 undefined undefined undefined' });
  const unsupported = await run('enum Day { Mon, Tue }');
  assert.equal(unsupported.ok, false);
  assert.match(unsupported.output, /erasable types/);
  assert.equal((await run('import fs from "node:fs"')).ok, false);
  assert.equal((await javascript('let n: number = 5')).ok, false);
});
