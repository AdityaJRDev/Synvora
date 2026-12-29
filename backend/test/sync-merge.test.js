const test = require('node:test');
const assert = require('node:assert/strict');
const { indexRows, compare, resolve, equivalent } = require('../sync-merge');

const row = ['1', 'Ada', '90'];
const index = rows => indexRows(rows, [0], 3);
function review(base, project, remote) {
  const source = index(remote);
  return { changes: compare(index(base), index(project), source), source, keys: [0], columns: ['id','name','score'] };
}
const merge = (fields = {}) => ({ use: 'merge', fields });

test('composite keys handle separators, changes in order, NULLs and duplicate keys', () => {
  const rows = [['a,b', 'c', null], ['a', 'b,c', '']];
  const a = indexRows(rows, [0,1], 3);
  assert.ok(equivalent(a, indexRows(rows.reverse(), [0,1], 3)));
  assert.throws(() => index([row, row]), /duplicate/);
  assert.throws(() => index([[null, 'a', null]]), /NULL/);
  assert.throws(() => indexRows([row], [], 3), /primary key/);
  assert.throws(() => index([['1', 'bad\0name', '']]), /text/);
});

test('source edits and identical changes converge with no outbound writes', () => {
  const copy = ['1','Ada','95'];
  for (const [local, remote] of [[[row], [copy]], [[copy], [copy]], [[], []], [[row], []]]) {
    const plan = review([row], local, remote);
    assert.deepEqual(plan.changes, []);
    const { writes, desired } = resolve(plan, []);
    assert.deepEqual(writes, []);
    assert.deepEqual(desired, index(remote));
  }
});

test('independent fields merge while preserving new source rows and untouched NULLs', () => {
  const remote = ['1', 'Ada', '91'];
  const extra = ['3', 'new', null];
  const plan = review([row], [['1', null, '90']], [remote, extra]);
  assert.deepEqual(plan.changes[0].conflicts, []);
  assert.deepEqual(resolve(plan, [merge()]).writes, [{ before: remote, after: ['1',null,'91'] }]);
  assert.deepEqual(resolve(plan, [{ use: 'source' }]).desired, plan.source);
});

test('every field conflict requires an explicit choice and custom values keep NULL distinct from empty', () => {
  const plan = review([row], [['1','a','2']], [['1','b','3']]);
  assert.throws(() => resolve(plan, []), /every/);
  assert.throws(() => resolve(plan, [merge({ 1:'project' })]), /conflicting/);
  assert.throws(() => resolve(plan, [merge({ 1:'project', 2:{ custom: 1 } })]), /text/);
  const pick = fields => resolve(plan, [merge(fields)]).writes[0].after;
  assert.deepEqual(pick({ 1:'source', 2:'project' }), ['1','b','2']);
  assert.deepEqual(pick({ 1:{ custom:'' }, 2:{ custom:null } }), ['1','',null]);
});

test('concurrent inserts and delete versus edit require a whole-row decision', () => {
  const other = ['1', 'Another', '99'];
  for (const [base, local, remote] of [[[],[row],[other]], [[row],[],[other]], [[row],[other],[]]]) {
    const plan = review(base, local, remote);
    assert.deepEqual(plan.changes[0].conflicts, [-1]);
    assert.throws(() => resolve(plan, [merge()]), /conflicting/);
    assert.deepEqual(resolve(plan, [merge({ '-1':'source' })]).writes, []);
    assert.deepEqual(resolve(plan, [merge({ '-1':'project' })]).desired, index(local));
  }
});

test('row, batch and total size limits apply to inputs and resolved results', () => {
  const rows = Array.from({length: 2001}, (_, i) => [String(i),'','']);
  assert.throws(() => index(rows), /2,000/);
  assert.throws(() => review([], rows.slice(0,101), []), /100/);
  assert.throws(() => index(rows.slice(0,100).map(([id]) => [id, 'x'.repeat(12000), ''])), /1 MiB/);
  const plan = review([row], [['1','a','90']], [['1','b','90']]);
  assert.throws(() => resolve(plan, [merge({ 1:{ custom:'x'.repeat(16384) } })]), /16 KiB/);
});
