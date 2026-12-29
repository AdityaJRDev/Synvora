// Values are text or null. A missing row is represented by null, which is
// different from an existing row containing SQL NULLs.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
class SyncError extends Error {}

function indexRows(rows, keys, width) {
  const index = new Map();
  if (!keys.length || !keys.every(i => Number.isInteger(i) && i >= 0 && i < width))
    throw new SyncError('Two-way sync requires a primary key.');
  let bytes = 0;
  for (const row of rows) {
    const size = Buffer.byteLength(JSON.stringify(row)) + 1;
    if (size > 16384 || (bytes += size) > 1048576 || index.size >= 2000)
      throw new SyncError('Two-way limit reached. Use up to 2,000 rows, 1 MiB total and 16 KiB per row.');
    if (row.length !== width || row.some(v => v !== null &&
        (typeof v !== 'string' || v.includes('\0') || !v.isWellFormed())))
      throw new SyncError('Use text and NULL values in linked tables.');
    const parts = keys.map(i => row[i]);
    const key = JSON.stringify(parts);
    if (parts.includes(null) || index.has(key))
      throw new SyncError('Fix duplicate or NULL primary keys in the project and check again.');
    index.set(key, row);
  }
  return index;
}

function equivalent(left, right) {
  return left.size === right.size && [...left].every(([key, row]) => same(row, right.get(key)));
}

// Only local changes need approval. A remote-only change follows the source.
function compare(base, local, source) {
  const changes = [];
  for (const key of new Set([...base.keys(), ...local.keys()])) {
    const previous = base.get(key) ?? null;
    const project = local.get(key) ?? null;
    const remote = source.get(key) ?? null;
    if (same(project, previous) || same(project, remote)) continue;
    const conflicts = [];
    let merged = project;
    let kind = !remote ? 'Insert' : !project ? 'Delete' : 'Update';
    if (!same(remote, previous)) {
      if (!previous || !project || !remote) {
        kind = !previous ? 'Concurrent inserts' : !project ? 'Local delete vs source edit' : 'Local edit vs source delete';
        conflicts.push(-1);
      } else {
        merged = project.map((value, i) => {
          if (value === previous[i]) return remote[i];
          if (remote[i] !== previous[i] && remote[i] !== value) conflicts.push(i);
          return value;
        });
        kind = conflicts.length ? 'Overlapping edits' : 'Merged edits';
      }
    }
    if (same(merged, remote) && !conflicts.length) continue;
    changes.push({ key, previous, project, remote, merged, kind, conflicts });
    if (changes.length > 100) throw new SyncError('Review up to 100 project row changes at once. Reduce the local batch.');
  }
  return changes;
}

function resolve(plan, choices) {
  if (!Array.isArray(choices) || choices.length !== plan.changes.length)
    throw new SyncError('Review every pending row first.');
  const desired = new Map(plan.source);
  const writes = [];
  plan.changes.forEach((change, index) => {
    const decision = choices[index];
    const { key, remote, merged, conflicts, project } = change;
    let row = merged?.slice() ?? null;
    if (decision?.use === 'source') return;
    if (decision?.use !== 'merge') throw new SyncError('Choose a resolution for every row.');
    for (const i of conflicts) {
      const field = decision.fields?.[i];
      if (i === -1 && ['project', 'source'].includes(field)) row = field === 'project' ? project : remote;
      else if (i >= 0 && ['project', 'source'].includes(field)) row[i] = field === 'project' ? project[i] : remote[i];
      else if (i >= 0 && field && Object.hasOwn(field, 'custom') && !plan.keys.includes(i)) row[i] = field.custom;
      else throw new SyncError('Resolve each conflicting value before applying.');
    }
    if (same(remote, row)) return;
    if (row) desired.set(key, row);
    else desired.delete(key);
    writes.push({ before: remote, after: row });
  });
  indexRows(desired.values(), plan.keys, plan.columns.length);
  return { desired, writes };
}

module.exports = { indexRows, equivalent, compare, resolve, same, SyncError };
