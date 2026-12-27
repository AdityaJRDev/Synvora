const test = require('node:test');
const assert = require('node:assert/strict');
const { python } = require('../python');

const run = (source, stdin, signal) => python(source, 'lessons/score.py', stdin, signal);

test('Python runs the standard library and reads UTF-8 answers in order', async () => {
  const result = await run('import json, math, statistics\nname = input()\nvalues = json.loads(input())\nprint(name, statistics.mean(values), math.isqrt(81))', 'வணக்கம்\n[3, 4, 5]');
  assert.deepEqual(result, { ok: true, output: 'வணக்கம் 4 9' });
  assert.deepEqual(await run('print("first", end=""); print("second")'), { ok: true, output: 'firstsecond' });
});

test('Python runs have fresh globals, no mounted host files and no inherited environment', async () => {
  const first = await run('import os, sys\nsecret = "local"\nprint(sys.platform, sorted(os.environ), os.path.exists("package.json"))');
  assert.deepEqual(first, { ok: true, output: "wasi ['PYTHONHOME', 'PYTHONPATH', 'PYTHON_COLORS'] False" });
  assert.deepEqual(await run('print("secret" in globals())'), { ok: true, output: 'False' });
  const write = await run('open("temporary.txt", "w").write("demo")');
  assert.deepEqual(write.files, [{ path: 'temporary.txt', code: 'demo', changed: false }]);
  assert.equal((await run('import os; print(os.path.exists("temporary.txt"))')).output, 'False');
});

test('Python 3.14 imports nested packages and sibling modules and uses project-relative CSV data', async () => {
  const source = [
    'import sys, json, csv',
    'from util.calc import total',
    'from sibling import day',
    'rows = list(csv.DictReader(open("data/hours.csv")))',
    'print(sys.version_info[:3], day, total(rows))',
    'with open("data/results.json", "w") as out:',
    '    json.dump({"total": total(rows)}, out)',
    'open("notes.txt", "a").write(" world")',
  ].join('\n');
  const path = 'app/main.py';
  const entries = Object.entries({
    [path]: source, 'app/sibling.py': 'day = "Friday"', 'util/__init__.py': '',
    'util/calc.py': 'def total(rows): return sum(int(row["hours"]) for row in rows)',
    'data/hours.csv': 'hours\n3\n4', 'notes.txt': 'Hello',
  }).map(([path, code]) => ({ path, code, folder: false }));
  const result = await python(source, path, '', undefined, { entries });
  assert.equal(result.output, '(3, 14, 11) Friday 7');
  assert.deepEqual(result.files, [
    { path: 'data/results.json', code: '{"total": 7}', changed: false },
    { path: 'notes.txt', code: 'Hello world', changed: true },
  ]);
  assert.equal(entries.at(-1).code, 'Hello');
});

test('virtual disk rejects oversized writes, skips binary results and discards failed runs', async () => {
  for (const action of ['f.seek(1000000000); f.write("x")', 'f.truncate(1000000000)']) {
    const result = await run('with open("large.txt","w") as f:\n    ' + action);
    assert.equal(result.ok, false);
    assert.match(result.output, /temporary file limit/);
  }
  const binary = await run('open("bad.txt","wb").write(bytes([255])); open("bad.exe","w").write("demo")');
  assert.equal(binary.omitted, 2);
  assert.equal(binary.files, undefined);
  const failed = await run('open("partial.txt","w").write("demo"); raise ValueError("stop")');
  assert.equal(failed.ok, false);
  assert.equal(failed.files, undefined);
  assert.equal((await run('open("/.runtime/lib/python3.14/json/__init__.py", "w")')).ok, false);
});

test('extended Python profile allows a larger allocation but still has a memory ceiling', async () => {
  const extended = source => python(source, 'main.py', '', undefined, { extended: true });
  assert.equal((await extended('print(len(bytes(45_000_000)))')).output, '45000000');
  assert.match((await extended('print(len(bytes(160_000_000)))')).output, /MemoryError/);
});

test('Python reports the script path, line and input errors', async () => {
  const error = await run('print("before")\nprint(1/0)');
  assert.equal(error.ok, false);
  assert.match(error.output, /before[\s\S]*"lessons\/score.py", line 2[\s\S]*ZeroDivisionError/);
  assert.match((await run('if True')).output, /SyntaxError/);
  assert.match((await run('input()')).output, /Program input/);
  assert.deepEqual(await run('import sys; sys.exit(4)'), { ok: false, output: 'Python exited with code 4.' });
});

test('Python caps output, memory and time and can run again', async () => {
  const noisy = await run('print("x" * 50000)');
  assert.equal(noisy.ok, false);
  assert.ok(noisy.output.length <= 16000);
  assert.match(noisy.output, /Output stopped/);
  assert.match((await run('x = bytes(100_000_000)')).output, /MemoryError/);
  const timeout = await run('while True: pass');
  assert.equal(timeout.ok, false);
  assert.match(timeout.output, /timed out/);
  assert.equal((await run('print(6 * 7)')).output, '42');
});

test('a Python worker can be stopped while it is running', async () => {
  const controller = new AbortController();
  const pending = run('while True: pass', '', controller.signal);
  setTimeout(() => controller.abort(), 200);
  assert.deepEqual(await pending, { ok: false, output: 'Python execution stopped.' });
});
