// Rights come from the authenticated principal, never a client-provided role.
const defaults = Object.freeze({ member: 'edit', editor: 'edit', viewer: 'read', shareResults: true, allowCopies: false });
const closed = Object.freeze({ member: 'none', editor: 'none', viewer: 'none', shareResults: false, allowCopies: false });
const levels = ['none', 'read', 'edit'];
const identity = value => typeof value === 'string' && /^(?:[a-f0-9]{24}|[a-f0-9-]{36})$/.test(value);
const lower = str => str.replace(/[A-Z]/g, c => c.toLowerCase());
function valid(policy) {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy) ||
      !Object.keys(policy).every(key => Object.hasOwn(defaults, key) || ['users', 'tables'].includes(key)) ||
      !levels.includes(policy.member) || !levels.includes(policy.editor) ||
      !['read', 'none'].includes(policy.viewer) || typeof policy.shareResults !== 'boolean' ||
      typeof policy.allowCopies !== 'boolean') return false;
  const { users = [], tables = [] } = policy;
  return Array.isArray(users) && users.length <= 100 &&
    users.every(r => r && Object.keys(r).length === 2 && identity(r.id) && levels.includes(r.mode)) &&
    new Set(users.map(r => r.id)).size === users.length &&
    Array.isArray(tables) && tables.length <= 200 &&
    tables.every(r => r && Object.keys(r).length === 3 &&
      (['all','member','editor','viewer'].includes(r.who) || identity(r.who)) &&
      typeof r.name === 'string' && r.name.length > 0 && r.name.length <= 180 && !r.name.includes('\0') &&
      ['none','read'].includes(r.mode));
}
function rules(project) {
  if (project.dbPolicy === undefined) return defaults;
  return valid(project.dbPolicy) ? project.dbPolicy : closed;
}
function level(project, actor) {
  if (actor.owner) return 'edit';
  const p = rules(project);
  const mode = p.users?.find(u => u.id === actor.user?.id)?.mode ?? p[actor.role || 'member'];
  return actor.role === 'viewer' && mode === 'edit' ? 'read' : mode;
}
function limits(project, actor) {
  if (actor.owner) return [];
  return (rules(project).tables || []).filter(rule => ['all', actor.role || 'member', actor.user?.id].includes(rule.who));
}
function tableMode(restrictions, name) {
  if (typeof name !== 'string') return 'none';
  let mode = 'edit';
  for (const r of restrictions) {
    if (lower(name) !== lower(r.name)) continue;
    if (r.mode === 'none') return 'none';
    mode = 'read';
  }
  return mode;
}
function present(project, actor) {
  const { database, databaseRef, dbPolicy, ...copy } = project;
  const policy = rules(project);
  const mode = level(project, actor);
  const restricted = limits(project, actor);
  if (actor.role) copy.entries = project.entries.filter(entry => !entry.archive);
  if (mode !== 'none' && databaseRef) copy.databaseRef = databaseRef;
  if (actor.owner && database) copy.database = database;
  copy.dbAccess = { mode, copy: !!actor.owner || (mode !== 'none' && policy.allowCopies && !restricted.length),
    limited: !!restricted.length, shareResults: policy.shareResults && !restricted.length,
    revision: project.dbAccessRevision || 0 };
  if (actor.owner) copy.dbPolicy = policy;
  return copy;
}
function permitted(project, actor, action) {
  const mode = level(project, actor);
  if (mode === 'none') return false;
  if (action === 'inspect') return true;
  if (action === 'query' || action === 'edit' || action === 'execute') return mode === 'edit';
  if (limits(project, actor).length) return false;
  if (action === 'portable') return actor.owner || rules(project).allowCopies;
  return mode === 'edit';
}
module.exports = { valid, rules, level, present, permitted, limits, tableMode };
