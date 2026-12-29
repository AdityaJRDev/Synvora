const { randomUUID } = require('node:crypto');
const languages = require('./languages.json');

class ProjectError extends Error {}
function check(ok, message) {
  if (!ok) throw new ProjectError(message);
}

function checkPath(path, folder) {
  check(typeof path === 'string' && path.length <= 180 && path.split('/').length <= 10,
    'Use a path up to 180 characters and 10 levels.');
  for (const name of path.split('/')) {
    check(/^[\p{L}\p{N}_-][\p{L}\p{N}_ .-]{0,79}$/u.test(name) && !/[. ]$/.test(name)
      && !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name)
      && !/^(node_modules|__proto__|constructor|prototype)$/i.test(name)
      && name === name.normalize('NFC'), 'Use relative paths with simple file names and / between folders.');
  }
  check(folder || (path.split('/').at(-1).includes('.') && Object.hasOwn(languages, path.split('.').at(-1).toLowerCase())),
    'Unsupported file type. Choose ' + Object.keys(languages).map(ext => '.' + ext).join(', ') + '.');
}

function checkCode(code) {
  check(typeof code === 'string' && code.length <= 64000 && !code.includes('\0') && code.isWellFormed(),
    'Use UTF-8 text up to 64,000 characters per file.');
}

function validate(project) {
  check(project?.version === 1 && Number.isSafeInteger(project.seq) && project.seq >= 0 &&
    Array.isArray(project.entries) && project.entries.length <= 100, 'Limit projects to 100 files and folders including the archive.');
  if (project.dbPolicy !== undefined)
    check(require('./access').valid(project.dbPolicy), 'Invalid database permissions.');
  if (project.databaseRef !== undefined) {
    const ref = project.databaseRef;
    check(!project.database && typeof ref?.id === 'string' && /^[a-f0-9-]{36}$/.test(ref.id) &&
      Number.isSafeInteger(ref.bytes) && ref.bytes >= 4096 && ref.bytes <= 1024 ** 3 && !(ref.bytes % 4096),
    'Invalid database reference.');
  }
  if (project.database !== undefined) {
    const image = project.database;
    check(typeof image === 'string' && image.length <= 349528, 'Use a project database up to 256 KiB.');
    const data = Buffer.from(image, 'base64');
    check(data.length >= 4096 && data.length <= 262144 && data.length % 4096 === 0 &&
      data.toString('base64') === image && data.toString('latin1', 0, 16) === 'SQLite format 3\0' &&
      data.readUInt16BE(16) === 4096, 'Invalid Synvora database image.');
  }
  const ids = new Set();
  const paths = new Set();
  const folders = new Set();
  let active = 0;
  let size = 0;
  for (const item of project.entries) {
    check(typeof item?.id === 'string' && /^(main|[a-f0-9-]{36})$/.test(item.id) && !ids.has(item.id)
      && typeof item.folder === 'boolean' && Number.isSafeInteger(item.revision) && item.revision >= 0,
    'Invalid project entry.');
    ids.add(item.id);
    checkPath(item.path, item.folder);
    if (!item.folder) {
      checkCode(item.code);
      size += Buffer.byteLength(item.code);
    }
    if (item.archive) {
      check(typeof item.archive === 'string' && /^[a-f0-9-]{36}$/.test(item.archive), 'Invalid archive.');
      continue;
    }
    const key = item.path.toUpperCase();
    check(!paths.has(key), 'A file or folder already has that name.');
    paths.add(key);
    if (item.folder) folders.add(item.path);
    else active++;
  }
  check(active, 'Keep at least one file in the project.');
  check(size <= 512000, 'Limit saved text to 512 KB including the archive.');
  for (const { path, archive } of project.entries) {
    if (!archive && path.includes('/')) check(folders.has(path.slice(0, path.lastIndexOf('/'))),
      'Create the parent folder first or restore it from the archive.');
  }
  return project;
}

// Legacy source stays untouched. Materialize the new format only on the first committed edit.
function readProject(w) {
  return w.project ?? { version: 1, seq: 0, entries: [
    { id: 'main', path: 'main.js', code: w.code, revision: w.revision ?? 0, folder: false },
  ] };
}

function entry(path, folder, code) {
  return { id: randomUUID(), path, folder, revision: 0, ...(folder ? {} : { code }) };
}

function importProject(data) {
  check(data?.version === 1 && Array.isArray(data.entries) && data.entries.length <= 100,
    'Choose a Synvora project with up to 100 files and folders.');
  const entries = data.entries.map(item => {
    check(typeof item?.folder === 'boolean', 'Invalid project entry.');
    return entry(item.path, item.folder, item.code);
  });
  return validate({ version: 1, seq: 0, entries, ...(data.database !== undefined ? { database: data.database } : {}) });
}

function editProject(current, op, owner) {
  const project = structuredClone(current);
  const { entries } = project;
  const target = entries.find(e => e.id === op.id);
  let added;
  if (op.action === 'save') {
    check(target && !target.folder && !target.archive, 'This file is archived or missing. Save a copy.');
    check(op.revision === target.revision, 'A newer version is available.');
    target.code = op.code;
    target.revision++;
  } else {
    check(current.seq === op.seq, 'The project changed. Close this dialog, review the files and try again.');
    if (op.action === 'create') {
      added = entry(op.path, op.folder === true, op.code ?? '');
      entries.push(added);
    } else if (op.action === 'restore' || op.action === 'purge') {
      check(target?.archive, 'This item is no longer archived.');
      const batch = target.archive;
      if (op.action === 'purge') {
        check(owner, 'Only the owner can permanently delete files.');
        project.entries = entries.filter(item => item.archive !== batch);
      } else {
        for (const item of entries) if (item.archive === batch) delete item.archive;
      }
    } else {
      check(target && !target.archive, 'Select an active file or folder.');
      const old = target.path;
      const group = entries.filter(item => !item.archive && (item === target || item.path.startsWith(old + '/')));
      if (op.action === 'move') {
        checkPath(op.path, target.folder);
        for (const item of group) item.path = op.path + item.path.slice(old.length);
      } else if (op.action === 'archive') {
        const batch = randomUUID();
        for (const item of group) item.archive = batch;
      } else throw new ProjectError('Unknown project operation.');
    }
  }
  project.seq++;
  return { project: validate(project), created: added?.id };
}

module.exports = { readProject, editProject, importProject, validate, ProjectError, checkCode, checkPath };
