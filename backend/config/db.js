async function mongoStore(uri) {
  if (!uri) throw new Error('Set MONGO_URI for MongoDB mode.');
  const mongoose = require('mongoose');
  const User = require('../models/User');
  const Workspace = require('../models/Workspace');
  const ChatLog = require('../models/ChatLog');
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await Promise.all([User.init(), Workspace.init(), ChatLog.init()]);
  // Expose the same JSON shapes as SQLite, including string identifiers.
  const plain = value => JSON.parse(JSON.stringify(value));
  return {
    engineFile() {
      const path = require('node:path');
      const folder = path.join(__dirname, '..', 'data');
      require('node:fs').mkdirSync(folder, { recursive: true });
      return path.join(folder, 'project-databases.sqlite');
    },
    close: () => mongoose.disconnect(),
    async databaseMembers(id) {
      const { members } = await Workspace.findById(id).select('members');
      return plain(await User.find({ _id: { $in: members } }).select('email')).map(u => ({ id: u._id, email: u.email }));
    },
    async byEmail(email) { return plain(await User.findOne({ email })); },
    async createUser(user) { await User.create(user); },
    async createWorkspace(doc) { await Workspace.create(doc); },
    async list(id) {
      const [rooms, user] = await Promise.all([
        Workspace.find({ $or: [{ tenantId: id }, { members: id }] }).select('name tenantId').sort({ createdAt: -1 }),
        User.findById(id).select('home').lean(),
      ]);
      return plain(rooms).map(room => ({ ...room, ...user?.home?.[room._id] }));
    },
    async home(userId, workspaceId, field, value) {
      if (!/^[a-f0-9]{24}$/.test(workspaceId) || !['pinned','archived','opened'].includes(field)) throw Error('Invalid home setting');
      await User.updateOne({ _id:userId },{ $set:{ ['home.' + workspaceId + '.' + field]:value } });
    },
    async workspace(id) { return plain(await Workspace.findById(id).select('-history')); },
    async versions(id) { return plain((await Workspace.findById(id).select('history')).history || []); },
    async saveVersions(id, previous, history) {
      const match = previous ? { 'project.seq': previous.seq } : { project: null };
      return (await Workspace.updateOne({ _id: id, ...match }, { $set: { history } })).modifiedCount === 1;
    },
    async addMember(id, member) {
      await Workspace.updateOne({ _id: id }, { $addToSet: { members: member } });
    },
    async saveProject(id, previous, project, history) {
      const match = previous ? { 'project.seq': previous.seq } : { project: null };
      const result = await Workspace.updateOne({ _id: id, ...match }, { $set: history ? { project, history } : { project } });
      return result.modifiedCount === 1;
    },
    async move(id, tile, position) {
      await Workspace.updateOne({ _id: id }, { $set: { ['layout.' + tile]: position } });
    },
    async messages(workspaceId) {
      return plain(await ChatLog.find({ workspaceId }).sort({ timestamp: -1, _id: -1 }).limit(100)).reverse();
    },
    async insertMessage(doc) { await ChatLog.create(doc); },
  };
}

function sqliteStore(file) {
  const { DatabaseSync } = require('node:sqlite');
  let folder;
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=1500;
    PRAGMA trusted_schema=OFF;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS users (
      _id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, passwordHash TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS workspaces (
      _id TEXT PRIMARY KEY, tenantId TEXT NOT NULL REFERENCES users, name TEXT NOT NULL,
      layout TEXT DEFAULT '{}', code TEXT NOT NULL, revision INTEGER DEFAULT 0, project TEXT
    );
    CREATE TABLE IF NOT EXISTS members (
      workspaceId TEXT REFERENCES workspaces, userId TEXT REFERENCES users,
      PRIMARY KEY (workspaceId, userId)
    );
    CREATE TABLE IF NOT EXISTS workspace_home (
      userId TEXT REFERENCES users, workspaceId TEXT REFERENCES workspaces,
      pinned INTEGER DEFAULT 0, archived INTEGER DEFAULT 0, opened INTEGER DEFAULT 0,
      PRIMARY KEY(userId, workspaceId)
    );
    CREATE TABLE IF NOT EXISTS messages (
      _id TEXT PRIMARY KEY, workspaceId TEXT REFERENCES workspaces,
      sender TEXT NOT NULL, message TEXT NOT NULL, timestamp TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat ON messages (workspaceId, timestamp DESC);
    CREATE INDEX IF NOT EXISTS recent_messages ON messages (workspaceId);
    CREATE INDEX IF NOT EXISTS member_rooms ON members (userId, workspaceId);
  `);
  // Only the fixed SQL statements below are cached. Values are always bound separately.
  const statements = new Map();
  function query(sql) {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql));
    return statements.get(sql);
  }
  // A single atomic schema change. Unmodified rows continue to use their original source.
  if (!query('PRAGMA table_info(workspaces)').all().some(c => c.name === 'project')) {
    if (file !== ':memory:' && query('SELECT 1 FROM workspaces LIMIT 1').get()) {
      query('VACUUM INTO ?').run(file + '.' + Date.now() + '.pre-project.sqlite');
    }
    db.exec('ALTER TABLE workspaces ADD COLUMN project TEXT');
  }
  if (!query('PRAGMA table_info(workspaces)').all().some(c => c.name === 'history'))
    db.exec("ALTER TABLE workspaces ADD COLUMN history TEXT DEFAULT '[]'");
  return {
    engineFile() {
      if (file !== ':memory:') return file;
      folder ??= require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'synvora-store-'));
      return require('node:path').join(folder, 'library.sqlite');
    },
    close: () => {
      statements.clear();
      db.close();
      if (folder) require('node:fs').rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    },
    databaseMembers: id => query('SELECT u._id AS id,u.email FROM users u JOIN members m ON u._id=m.userId WHERE m.workspaceId=?').all(id),
    byEmail: email => query('SELECT * FROM users WHERE email=?').get(email),
    createUser: u => query('INSERT INTO users VALUES (?,?,?)').run(u._id, u.email, u.passwordHash),
    createWorkspace: w => query('INSERT INTO workspaces (_id,tenantId,name,code,project) VALUES (?,?,?,?,?)')
      .run(w._id, w.tenantId, w.name, w.code, w.project ? JSON.stringify(w.project) : null),
    list: id => query(`SELECT w._id, w.name, w.tenantId, h.pinned, h.archived, h.opened
      FROM workspaces w LEFT JOIN workspace_home h ON h.workspaceId=w._id AND h.userId=?
      WHERE w.tenantId=? OR w._id IN (SELECT workspaceId FROM members WHERE userId=?)
      ORDER BY w.rowid DESC`).all(id,id,id).map(({ pinned,archived,opened,...room }) =>
        pinned === null ? room : { ...room,pinned:!!pinned,archived:!!archived,opened }),
    home(userId, workspaceId, field, value) {
      if (!['pinned','archived','opened'].includes(field)) throw Error('Invalid home setting');
      query(`INSERT INTO workspace_home (userId,workspaceId,${field}) VALUES (?,?,?)
        ON CONFLICT(userId,workspaceId) DO UPDATE SET ${field}=excluded.${field}`)
        .run(userId,workspaceId,Number(value));
    },
    workspace(id) {
      const w = query('SELECT _id,tenantId,name,layout,code,revision,project FROM workspaces WHERE _id=?').get(id);
      if (!w) return null;
      const members = query('SELECT userId FROM members WHERE workspaceId=?').all(id).map(m => m.userId);
      return { ...w, project: JSON.parse(w.project), members, layout: JSON.parse(w.layout) };
    },
    addMember: (id, member) => query('INSERT OR IGNORE INTO members VALUES (?,?)').run(id, member),
    versions: id => JSON.parse(query('SELECT history FROM workspaces WHERE _id=?').get(id).history || '[]'),
    saveVersions: (id, previous, history) => query(
      "UPDATE workspaces SET history=? WHERE _id=? AND json_extract(project,'$.seq') IS ?")
      .run(JSON.stringify(history), id, previous?.seq ?? null).changes === 1,
    saveProject(id, previous, project, history) {
      const match = " WHERE _id=? AND json_extract(project,'$.seq') IS ?";
      const args = [id, previous?.seq ?? null];
      if (history) return query('UPDATE workspaces SET project=?,history=?' + match)
        .run(JSON.stringify(project), JSON.stringify(history), ...args).changes === 1;
      return query('UPDATE workspaces SET project=?' + match).run(JSON.stringify(project), ...args).changes === 1;
    },
    move: (id, tile, pos) => query('UPDATE workspaces SET layout=json_set(layout,?,json(?)) WHERE _id=?')
      .run('$.' + tile, JSON.stringify(pos), id),
    messages: id => query('SELECT * FROM messages WHERE workspaceId=? ORDER BY rowid DESC LIMIT 100')
      .all(id).reverse(),
    insertMessage: m => query('INSERT INTO messages VALUES (?,?,?,?,?)')
      .run(m._id, m.workspaceId, m.sender, m.message, m.timestamp),
  };
}

module.exports = { sqliteStore, mongoStore };
