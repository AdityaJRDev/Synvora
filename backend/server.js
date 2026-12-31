const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { once } = require('node:events');
const express = require('express');
const { Server } = require('socket.io');
const { randomBytes } = require('node:crypto');
const { hash, verify, sessions } = require('./auth');
const { sqliteStore, mongoStore } = require('./config/db');
const { registerWorkspace } = require('./workspace');
const { importProject, ProjectError, checkCode } = require('./project');
const { installPreview } = require('./preview');
const { version } = require('./package.json');

const newId = () => randomBytes(12).toString('hex');
const starter = [
  '// Edit this file, then press Run.',
  'const team = ["Ada", "Lin", "Sam"];',
  '',
  'function greet(name) {',
  '  return "Hello, " + name + "!";',
  '}',
  '',
  'team.forEach(name => console.log(greet(name)));',
].join('\n');

function emailOf(body) {
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

function createHub({ db, port = 5000, origin, useDocker = false, model, desktopKey, vaultKey, teamLoopback = false }) {
  const app = express();
  const server = http.createServer(app);
  const configured = origin && new URL(origin);
  function allowed(req) {
    const { host, origin: source, cookie } = req.headers;
    const localPort = server.address()?.port;
    if (!localPort) return false;
    const endpoint = '127.0.0.1:' + localPort;
    if (desktopKey) return host === endpoint && (!source || source === 'http://' + endpoint) &&
      !!cookie?.split(/;\s*/).includes('synvoraDesktop=' + desktopKey);
    // Validate the Host even on requests that omit Origin. The development
    // proxy keeps the original Host for HTTP and Socket.IO.
    const dev = localPort === 5000 && (host === '127.0.0.1:5173' || host === 'localhost:5173');
    if (host !== endpoint && host !== 'localhost:' + localPort && !dev && host !== configured?.host) return false;
    return !!host && (!source || source === (configured?.origin || 'http://' + host));
  }
  const io = new Server(server, {
    maxHttpBufferSize: 512 * 1024,
    allowRequest: (req, done) => done(null, allowed(req)),
  });
  const auth = sessions(io, origin?.startsWith('https:') || false);
  const issuePreview = installPreview(app);
  io.engine.use((req, res, next) => {
    if (!allowed(req)) return res.writeHead(403).end();
    next();
  });
  const attempts = new Map();
  const cleanup = setInterval(() => attempts.clear(), 60000).unref();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    if (!allowed(req)) return res.sendStatus(403);
    const other = req.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
    const ws = configured?.protocol === 'https:' ? 'wss://' : 'ws://';
    res.set({
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), payment=()',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        'frame-src http://' + other + ':' + server.address().port + '/__synvora_preview/; ' +
        "connect-src 'self' " + ws + req.headers.host + "; object-src 'none'; base-uri 'none'; " +
        "form-action 'self'; frame-ancestors 'none'",
    });
    next();
  });
  app.post('/api/workspaces', express.json({ limit: '3200kb' }));
  app.use('/api', express.json({ limit: '8kb' }), (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.session = auth.get(req);
    next();
  });
  app.get('/api/health', (_, res) => res.json({ ok: true, service: 'synvora-workspace', version }));
  async function signIn(res, profile) {
    const session = auth.issue(res, profile);
    try { await syncCenter.signIn(session); }
    catch { console.warn('Could not restore scheduled links. Check the local connection store.'); }
    res.json(profile);
  }
  if (desktopKey) {
    // Reserved identifier cannot be used via email login or invitation.
    app.post('/api/personal', async (req, res) => {
      const email = 'This device';
      let user = await db.byEmail(email);
      if (!user) {
        user = { _id: newId(), email, passwordHash: 'local-only' };
        try { await db.createUser(user); }
        catch (error) {
          if (error.errcode !== 2067) throw error;
          user = await db.byEmail(email);
          if (!user) throw error;
        }
      }
      const profile = { id: user._id, email };
      auth.revoke(req.session?.key);
      await signIn(res, profile);
    });
  }
  app.post(['/api/register', '/api/login'], async (req, res) => {
    const count = (attempts.get(req.ip) || 0) + 1;
    attempts.set(req.ip, count);
    if (count > 30) return res.status(429).json({ error: 'Try again in one minute.' });
    const email = emailOf(req.body);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || password.length < 10 || password.length > 128) {
      return res.status(400).json({ error: 'Use a valid email and a password of 10–128 characters.' });
    }
    let user = await db.byEmail(email);
    if (req.path === '/api/register') {
      if (user) return res.status(409).json({ error: 'Email already registered. Sign in instead.' });
      user = { _id: newId(), email, passwordHash: await hash(password) };
      await db.createUser(user);
    } else if (!await verify(password, user?.passwordHash)) {
      return res.status(401).json({ error: 'Incorrect email or password.' });
    }
    const profile = { id: user._id, email };
    auth.revoke(req.session?.key);
    await signIn(res, profile);
  });
  app.use('/api', (req, res, next) => {
    if (!req.session) return res.status(401).json({ error: 'Sign in to continue.' });
    req.user = req.session.user;
    next();
  });
  app.post('/api/logout', (req, res) => {
    auth.revoke(req.session.key);
    res.clearCookie('synvora').json({ ok: true });
  });
  app.get('/api/me', (req, res) => res.json(req.user));
  app.get('/api/sync-center', async (req, res) => {
    res.json({ enabled:!!vault, links:await syncCenter.list(req.session) });
  });
  app.post('/api/sync-center', async (req, res) => {
    const result = await syncCenter.control(req.session, req.body);
    if (result.error) return res.status(409).json(result);
    res.json(result);
  });
  app.get('/api/workspaces', async (req, res) => {
    const list = await db.list(req.user.id);
    res.json(list.map(w => ({ ...w, syncStatus:syncCenter.backgroundStatus(w._id, req.user.id) })));
  });
  app.post('/api/workspaces/:id/home', async (req,res) => {
    const { id } = req.params;
    const { field, value } = req.body || {};
    if (!['pinned','archived'].includes(field) || typeof value !== 'boolean')
      return res.status(400).json({ error:'Choose a valid workspace preference.' });
    if (!/^[a-f0-9]{24}$/.test(id) || !(await db.list(req.user.id)).some(room => room._id === id))
      return res.status(403).json({ error:'Workspace unavailable. Refresh your list.' });
    await db.home(req.user.id,id,field,value);
    res.json({ [field]:value });
  });
  const cloning = new Set();
  app.post('/api/git/clone', async (req, res) => {
    const git = require('./git');
    const personal = !!desktopKey && req.user.email === 'This device';
    const authenticated = req.body?.authenticated === true;
    if (authenticated && !personal) return res.status(403).json({ error:'Use the personal desktop session for GitHub sign-in.' });
    if (cloning.size >= 2 || cloning.has(req.user.id)) return res.status(409).json({ error:'A clone is already in progress. Try again shortly.' });
    cloning.add(req.user.id);
    try {
      const repo = git.github(req.body?.repo);
      const name = (req.body?.name || repo.split('/')[1]).trim();
      if (!name || name.length > 60) return res.status(400).json({ error:'Choose a workspace name up to 60 characters.' });
      const workspace = { _id:newId(), name, tenantId:req.user.id };
      const hidden = await git.clone({ db, id:workspace._id, repo, authenticated,
        live:() => !req.session.revoked && !res.destroyed,
        create:project => db.createWorkspace({ ...workspace, code:'', project }) });
      res.status(201).json({ ...workspace, hidden });
    } catch (err) { res.status(400).json(git.failure(err)); }
    finally { cloning.delete(req.user.id); }
  });
  app.post('/api/workspaces', async (req, res) => {
    const name = typeof req.body?.name === 'string' && req.body.name.trim();
    if (!name || name.length > 60) return res.status(400).json({ error: 'Choose a name up to 60 characters.' });
    const { code = starter } = req.body;
    let project;
    try {
      checkCode(code);
      if ('project' in req.body) project = importProject(req.body.project);
    } catch (err) {
      if (err instanceof ProjectError) return res.status(400).json({ error: err.message });
      throw err;
    }
    const workspace = { _id: newId(), name, tenantId: req.user.id };
    await db.createWorkspace({ ...workspace, code: project ? '' : code, project });
    res.status(201).json(workspace);
  });
  app.post('/api/workspaces/:id/members', async (req, res) => {
    const { id } = req.params;
    const room = /^[a-f0-9]{24}$/.test(id) && await db.workspace(id);
    if (room?.tenantId !== req.user.id) return res.status(403).json({ error: 'Only the owner can add members.' });
    const email = emailOf(req.body);
    const member = email && await db.byEmail(email);
    if (!member) return res.status(404).json({ error: 'Ask your teammate to create an account here first.' });
    if (member._id === req.user.id) return res.status(400).json({ error: 'You already own this workspace.' });
    await db.addMember(id, member._id);
    res.json({ ok: true });
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'Unknown request.' }));
  const dist = path.join(__dirname, '../frontend/dist');
  app.use('/assets', express.static(path.join(dist, 'assets'), { maxAge: '1y', immutable: true }));
  app.use(express.static(dist, { setHeaders(res) { res.setHeader('Cache-Control', 'no-cache'); } }));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.code === 11000 || err.errcode === 2067) return res.status(409).json({ error: 'Already exists.' });
    const status = err.status || 500;
    if (status >= 500) console.error(err.message);
    res.status(status).json({ error: status >= 500 ? 'Server error.' : 'Invalid request.' });
  });
  let vault;
  if (vaultKey) {
    try { vault = require('./connection-vault').openVault(db.engineFile(), vaultKey); }
    catch { console.warn('Saved database logins unavailable. Check the local connection store.'); }
  }
  const syncCenter = registerWorkspace({ io, auth, db, newId, useDocker, model, issuePreview, teamLoopback, desktop: !!desktopKey, vault });
  return {
    server,
    async close() {
      clearInterval(cleanup);
      auth.close();
      await io.close();
      vault?.close();
      await db.close();
    },
  };
}

async function runningVersion(url) {
  const options = { signal: AbortSignal.timeout(2000), redirect: 'error' };
  try {
    const response = await fetch(url + '/api/health', options);
    if (!response.ok) return null;
    const health = await response.json();
    if (health?.ok !== true || health.service !== 'synvora-workspace') return null;
    // Never print arbitrary text supplied by an unrelated service on this port.
    return typeof health.version === 'string' && /^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(health.version) &&
      health.version.length <= 64 ? health.version : 'unknown';
  } catch {
    return null;
  }
}

function defaultDatabase(data) {
  const current = path.join(data, 'synvora.sqlite');
  const legacy = path.join(data, 'nexus.sqlite');
  return !fs.existsSync(current) && fs.existsSync(legacy) ? legacy : current;
}

async function main() {
  require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
  const { SYNVORA_DB = process.env.NEXUS_DB ?? 'sqlite', MONGO_URI, SQLITE_FILE, PORT = 5000,
    APP_ORIGIN, OLLAMA_MODEL, SYNVORA_RUNNER = process.env.NEXUS_RUNNER ?? 'quickjs' } = process.env;
  if (!['sqlite', 'mongo'].includes(SYNVORA_DB) || !['quickjs', 'docker'].includes(SYNVORA_RUNNER)) {
    throw new Error('Invalid SYNVORA_DB or SYNVORA_RUNNER.');
  }
  const data = path.join(__dirname, 'data');
  if (SYNVORA_DB === 'sqlite' && !SQLITE_FILE) fs.mkdirSync(data, { recursive: true });
  const db = SYNVORA_DB === 'mongo' ? await mongoStore(MONGO_URI) : sqliteStore(SQLITE_FILE || defaultDatabase(data));
  const hub = createHub({ db, vaultKey:process.env.SYNVORA_SYNC_KEY, port: PORT, origin: APP_ORIGIN, useDocker: SYNVORA_RUNNER === 'docker', model: OLLAMA_MODEL });
  const url = 'http://127.0.0.1:' + PORT;
  try {
    hub.server.listen(Number(PORT), '127.0.0.1');
    await once(hub.server, 'listening');
  } catch (err) {
    await hub.close();
    if (err.code !== 'EADDRINUSE') throw err;
    const running = await runningVersion(url);
    if (running === version) {
      console.log('Synvora is already running at ' + url + ' (version ' + version + ')');
      console.log('Open that URL. To apply backend changes, restart the original server.');
      return;
    }
    if (running) {
      throw new Error('Synvora is running at ' + url + ' (version ' + running + '). This checkout is ' +
        version + '. Save your work, stop the original server with Ctrl+C, then run npm start again.');
    }
    const alternative = Number(PORT) === 5100 ? 5101 : 5100;
    throw new Error('Port ' + PORT + ' is busy and Synvora could not be verified. ' +
      'To use another port in PowerShell, run $env:PORT="' + alternative + '"; npm start');
  }
  console.log('Synvora http://127.0.0.1:' + hub.server.address().port, 'version', version, SYNVORA_DB, SYNVORA_RUNNER);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => hub.close());
}

if (require.main === module) main().catch(err => { console.error(err.message); process.exit(1); });
module.exports = { createHub, defaultDatabase };
