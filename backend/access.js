// The owner is determined by the authenticated workspace, never by request data.
const defaults = Object.freeze({ member: 'edit', editor: 'edit', viewer: 'read', shareResults: true, allowCopies: false });
const closed = Object.freeze({ member: 'none', editor: 'none', viewer: 'none', shareResults: false, allowCopies: false });

function valid(policy) {
  return policy && typeof policy === 'object' && !Array.isArray(policy) &&
    Object.keys(policy).length === 5 &&
    ['edit', 'read', 'none'].includes(policy.member) &&
    ['edit', 'read', 'none'].includes(policy.editor) &&
    ['read', 'none'].includes(policy.viewer) &&
    typeof policy.shareResults === 'boolean' && typeof policy.allowCopies === 'boolean';
}
function rules(project) {
  if (project.dbPolicy === undefined) return defaults;
  return valid(project.dbPolicy) ? project.dbPolicy : closed;
}
function level(project, actor) {
  return actor.owner ? 'edit' : rules(project)[actor.role || 'member'];
}
function present(project, actor) {
  const { database, databaseRef, dbPolicy, ...copy } = project;
  const policy = rules(project);
  const mode = level(project, actor);
  if (actor.role) copy.entries = project.entries.filter(entry => !entry.archive);
  if (mode !== 'none' && databaseRef) copy.databaseRef = databaseRef;
  if (actor.owner && database) copy.database = database;
  copy.dbAccess = { mode, copy: !!actor.owner || (mode !== 'none' && policy.allowCopies),
    shareResults: policy.shareResults };
  if (actor.owner) copy.dbPolicy = policy;
  return copy;
}
function permitted(project, actor, action) {
  const mode = level(project, actor);
  if (mode === 'none') return false;
  if (action === 'inspect') return true;
  if (action === 'portable') return actor.owner || rules(project).allowCopies;
  return mode === 'edit';
}
module.exports = { valid, rules, level, present, permitted };
