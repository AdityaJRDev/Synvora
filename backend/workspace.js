const access = require('./access');
const { python } = require('./python');
const { catalogId } = require('./requirements.cjs');
const { docker, javascript, sql } = require('./runner');
const { readProject, editProject, checkCode, validate, ProjectError } = require('./project');
const { hostControls, joinTeam } = require('./team');
const { coediting } = require('./coedit');
const { versionHistory } = require('./history');
const { presentations } = require('./presentation');

function script(project, id) {
  return project.entries.find(item => !item.folder && !item.archive &&
    (id === undefined ? item.path === 'main.js' : item.id === id));
}

async function assistant(model, question, code) {
  if (question.toLowerCase() === 'check') {
    const result = await javascript(code, false, true);
    return result.ok ? 'Saved main.js passed the QuickJS syntax check. No code was executed.'
      : 'QuickJS syntax check failed. ' + result.output.slice(0, 1000);
  }
  if (!model || !question || question === 'help') {
    return 'Use @agent check to check saved JavaScript syntax, or Run to execute main.js. ' +
      (model ? 'Ask me about the saved file with @agent and a question.'
        : 'For code advice, set OLLAMA_MODEL on the server to an installed local model.');
  }
  try {
    const response = await fetch('http://127.0.0.1:11434/api/generate', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model, stream: false, options: { num_predict: 512 },
        system: 'Help the team with their JavaScript. Reply concisely in plain text. You cannot run commands.',
        prompt: 'Saved main.js:\n' + code.slice(0, 12000) + '\nQuestion:\n' + question,
      }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error();
    return (await response.json()).response.trim().slice(0, 6000) || 'No answer from the model.';
  } catch {
    return 'Local model unavailable. Check that Ollama is running and the model is installed.';
  }
}

function registerWorkspace({ io, auth, db, newId, useDocker, model, issuePreview, teamLoopback, desktop, vault }) {
  const running = new Set();
  const browsing = new Set();
  const thinking = new Set();
  const rooms = new Map();
  const sharing = new Set();
  const sessionKeys = new WeakMap();
  auth.onRevoke?.(({ key }) => {
    for (const [id, shared] of rooms) {
      if (!shared.sessions?.delete(key) || shared.sessions.size) continue;
      shared.actor.connected = false;
      shared.sync.stop();
      shared.sync = shared.manager = shared.actor = null;
      if (!shared.clients.size) rooms.delete(id);
    }
  });
  io.use(async (socket, next) => {
    try {
      const session = auth.get(socket.request);
      if (session && socket.handshake.auth?.invite) {
        socket.join('session:' + session.key);
        socket.data = { joining: true };
        return next();
      }
      const id = socket.handshake.auth?.workspace;
      if (!session || typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return next(new Error('Access denied'));
      const w = await db.workspace(id);
      if (!w || (w.tenantId !== session.user.id && !w.members.includes(session.user.id))
          || !auth.get(socket.request)) return next(new Error('Access denied'));
      // Local profiles only. A failed recency update must not block editing.
      try { await db.home(session.user.id,id,'opened',Date.now()); }
      catch { console.warn('Could not update recent workspaces.'); }
      if (!auth.get(socket.request)) return next(new Error('Access denied'));
      sessionKeys.set(socket, session.key);
      socket.data = { id, user: session.user, owner: w.tenantId === session.user.id, name: w.name };
      socket.join('session:' + session.key);
      next();
    } catch { next(new Error('Workspace unavailable')); }
  });

  io.on('connection', socket => {
    if (socket.data.joining) return joinTeam(socket, issuePreview, teamLoopback);
    attach(socket);
    if (socket.data.owner) hostControls(socket, attach, teamLoopback, sharing);
  });

  function workspaceContext(participant, sessionKey, mode) {
    const { user, id } = participant.data;
    if (!rooms.has(id)) {
      const clients = new Set();
      const demo = presentations(clients, newId);
      const history = versionHistory(db, id, demo.clear);
      rooms.set(id, { clients, history, demo, board:require('./git-board').branchBoard(clients), editing: coediting(db, id, clients, history), queue: Promise.resolve() });
    }
    const shared = rooms.get(id);
    const { clients, editing } = shared;
    function write(fn, actor = participant) {
      const result = shared.queue.then(() => actor.connected ? fn() : {});
      shared.queue = result.catch(() => {});
      return result;
    }
    const openSource = engine => require('./postgres').session(id, desktop, process.env, engine);
    const audit = require('./audit');
    const databaseFor = project => ({ file: db.engineFile(), workspace: id, limits: access.limits(project, participant.data), ref: project.databaseRef, legacy: project.database });
    function visible(data, actor) {
      if (!data?.project) return data;
      return { ...data, project: access.present(data.project, actor) };
    }
    const room = { emit(event, data, except) {
      for (const peer of clients) {
        if (peer !== except) peer.emit(event, visible(data, peer.data));
      }
    } };
    // Work on a private image outside the edit queue. Commit only if the exact
    // snapshot survives the run. The host never accepts a replacement image here.
    async function persist(seq, image, signal, beforeSave, actor = participant) {
      let saved = false;
      try {
        const committed = await write(async () => {
          const w = await db.workspace(id);
          const current = readProject(w);
          if (current.seq !== seq || signal?.aborted || !actor.connected) return false;
          const project = image && validate({ ...current, seq: seq + 1, database: undefined, databaseRef: image });
          // Serialize reviewed source writes with all project saves. An external
          // commit and a local save are two distinct transactions.
          if (beforeSave) await beforeSave();
          if (!image) return true;
          if (!await shared.history.commit(actor, w, project, 'database')) return false;
          saved = true;
          room.emit('saved', { project });
          return true;
        }, actor);
        return committed === true;
      } finally {
        if (image && !saved) require('./pages').retire(db.engineFile(), id, [image.id]);
      }
    }
    // The host owns background jobs. They can keep running with no open
    // editor, but never after the last participating session is revoked.
    if (participant.data.owner) {
      shared.sessions ??= new Set();
      shared.sessions.add(sessionKey);
      if (!shared.sync) {
        const emit = (event, data) => {
          for (const peer of clients) if (peer.data.owner && peer.data.user.id === user.id) peer.emit(event, data);
        };
        const actor = shared.actor = { connected:true, data:{ owner:true, user }, emit };
        const manager = shared.manager = require('./connection-manager').manager({
          id, owner:user.id, vault, openSource, notify:info => emit('database-profiles', info),
        });
        shared.sync = require('./database-sync').synchronizer({
          id, socket:actor, manager, running, databaseFor,
          persist:(seq,image,signal,hook) => persist(seq,image,signal,hook,actor),
          read:async () => {
            const w = await db.workspace(id);
            if (!w || String(w.tenantId) !== user.id) throw Error('Workspace unavailable');
            return readProject(w);
          },
          record(operation, outcome) {
            try { audit.log(db.engineFile(), id, user.email, operation, outcome); }
            catch { console.warn('Database activity unavailable.'); }
          },
        });
        shared.sync.restore(mode);
      } else shared.sync.activate(mode);
    }
    return { shared, clients, editing, room, write, persist, databaseFor, openSource, visible, audit };
  }

  function attach(socket) {
    const { user, id, role } = socket.data;
    const { shared, clients, editing, room, write, persist, databaseFor, openSource, visible, audit } =
      workspaceContext(socket, sessionKeys.get(socket), 'workspace');
    const sources = socket.data.owner ? { postgres: openSource('postgres'), mysql: openSource('mysql') } : {};
    const connector = payload => payload.engine === 'mysql' ? sources.mysql : sources.postgres;
    if (socket.data.owner) socket.once('disconnect', () => {
      sync.detach(socket);
      sources.postgres.close();
      sources.mysql.close();
    });
    const upload = require('./upload').uploads();
    let activeRun, importing;
    function claim(engine, preview, twoWay) {
      const session = sources[engine];
      if (session?.busy || !session?.page(preview) || (twoWay && !session.page(preview).twoWay)) return;
      sources[engine] = openSource(engine);
      return session;
    }
    const sync = socket.data.owner && shared.sync;
    clients.add(socket);
    function presence() {
      room.emit('presence', [...new Set([...clients].map(peer => peer.data.user.email))]);
    }
    presence();
    editing.presence();
    socket.on('disconnect', () => {
      activeRun?.controller.abort();
      importing?.abort();
      upload.clear();
      clients.delete(socket);
      shared.board.leave();
      shared.demo.leave(socket);
      editing.leave(socket);
      room.emit('live-edit', { peer: socket.id });
      if (!clients.size && !shared.sync?.list().length) {
        if (shared.actor) shared.actor.connected = false;
        rooms.delete(id);
      }
      presence();
    });
    let count = 0;
    let since = Date.now();
    function on(event, handler) {
      socket.on(event, async (payload, callback) => {
        const ack = result => {
          const operation = audit.describe(event, payload);
          if (operation) {
            try {
              audit.log(db.engineFile(), id, socket.data.user.email, operation,
                result.error || result.runOk === false ? 'Failed' : 'Success');
            } catch { console.warn('Database activity unavailable.'); }
          }
          if (typeof callback === 'function') callback(result);
        };
        if (Date.now() - since > 10000) { count = 0; since = Date.now(); }
        if (!(event === 'database' && payload?.action === 'chunk' && upload.accepts(payload.token)) && ++count > 120) return ack({ error: 'Slow down for a few seconds.' });
        if (!socket.connected) return;
        if (role && event === 'tile-moved') return ack({ error: 'Only local members can rearrange tiles.' });
        if (role === 'viewer' && !['snapshot', 'chat-message'].includes(event) &&
            !(event === 'database' && ['inspect', 'portable'].includes(payload?.action)))
          return ack({ error: 'Viewer access is read-only.' });
        try { ack(visible(await handler(payload ?? {}) || {}, socket.data)); }
        catch (error) {
          console.error(event, error.message);
          ack({ error: 'Workspace operation failed.' });
        }
      });
    }
    if (!role) on('preview-session', issuePreview);
    on('database-admin', async ({ action }) => {
      if (!socket.data.owner) return { error: 'Only the owner can manage access and activity.' };
      if (action === 'activity') return { events: audit.log(db.engineFile(), id) };
      if (action !== 'people') return { error: 'Unknown request.' };
      const people = new Map();
      for (const person of await db.databaseMembers(id))
        if (person.id !== socket.data.user.id) people.set(person.id, { ...person, role: 'member' });
      for (const peer of clients) {
        const { owner, user, role } = peer.data;
        if (!owner) people.set(user.id, { id: user.id, email: user.email, role: role || 'member' });
      }
      return { people: [...people.values()] };
    });
    on('database-sync', body => sync ? sync.request(body, socket, claim) : { error:'Only the owner can sync external tables.' });
    on('postgres', async payload => {
      const source = connector(payload);
      if (!source) return { error:'Only the owner can connect.' };
      if (payload.action === 'forget') {
        if (payload.confirm !== true) return { error:'Confirm removing the saved login.' };
        const result = sync.forget(payload.engine);
        if (!result.error) source.close();
        return { ...result, closed:!result.error };
      }
      if (payload.action === 'connect' && (payload.saved === true || payload.remember === true))
        return shared.manager.connect(source, payload, () => socket.connected && shared.sync === sync);
      return source.request(payload);
    });
    on('database-policy', payload => write(async () => {
      if (!socket.data.owner) return { error: 'Only the owner can change database access.' };
      if (!access.valid(payload.policy)) return { error: 'Choose valid access levels.' };
      const workspace = await db.workspace(id);
      const before = readProject(workspace);
      if (before.seq !== payload.seq) return { error: stale };
      const project = validate({ ...before, seq: before.seq + 1, dbPolicy: payload.policy, dbAccessRevision: before.seq + 1 });
      if (!await shared.history.commit(socket, workspace, project, 'permissions')) return { error: stale };
      room.emit('saved', { project }, socket);
      return { project };
    }));
    on('present', payload => write(async () => shared.demo.change(socket, payload, readProject(await db.workspace(id)))));
    on('branch-board', body => shared.board.handle(user,body,require('./git').validBranch));
    on('git', async body => {
      if (role || !socket.data.owner) return { error:'Only the workspace owner can use Git.' };
      const git = require('./git');
      const live = () => socket.connected;
      try {
        const result = await git.execute({
          board:shared.board,
          db, id, user, desktop, body, live,
          load:async () => readProject(await db.workspace(id)),
          replace:async (seq, project, move, undo) => {
            const result = await write(async () => {
              const workspace = await db.workspace(id);
              const current = readProject(workspace);
              if (current.seq !== seq) throw new ProjectError('Project changed. Refresh Git and try again.');
              if (clients.size > 1 || socket.data.editing)
                throw new ProjectError('Close other workspace sessions and leave Co-edit before changing branches.');
              await move();
              try {
                if (!await shared.history.commit(socket,workspace,project,'git'))
                  throw new ProjectError('Project changed. Refresh Git and try again.');
              } catch (err) { await undo(); throw err; }
              for (const file of current.entries) editing.forget(file.id);
              room.emit('saved',{ project, restored:true },socket);
              return true;
            });
            if (result !== true) throw new ProjectError('Session ended. Check the active branch.');
          },
        });
        if (['create','commit','switch','integrate','pull','merge'].includes(body.action)) shared.board.invalidate();
        return result;
      } catch (err) { return git.failure(err); }
    });
    on('co-edit', payload => write(() => editing.sync(socket, payload)));
    on('history', payload => write(async () => {
      const result = await shared.history.manage(socket, payload, clients, editing);
      if (result.restored) {
        room.emit('saved', result, socket);
        for (const peer of clients) room.emit('live-edit', { peer: peer.id });
      }
      return result;
    }));
    on('live-edit', ({ fileId, revision, code }) => {
      const edit = { peer: socket.id, sender: user.email };
      if (fileId !== undefined) {
        if (typeof fileId !== 'string' || fileId.length > 40 || !Number.isSafeInteger(revision)) return;
        try { checkCode(code); } catch { return { error: 'Invalid live edit.' }; }
        Object.assign(edit, { fileId, revision, code });
      }
      room.emit('live-edit', edit, socket);
    });
    on('snapshot', async () => {
      const workspace = await db.workspace(id);
      let project = readProject(workspace);
      if (project.database && socket.data.owner) {
        // Validate a legacy image inside WASM. Preserve the original as history
        // and only replace it if no other client has changed the project.
        const result = await sql('', undefined, { action: 'migrate', database: databaseFor(project) });
        if (result.image) await persist(project.seq, result.image);
        project = readProject(await db.workspace(id));
      }
      const main = script(project);
      const messages = await db.messages(id);
      return { project, workspaceId: id, history: true, code: main?.code, revision: main?.revision, layout: workspace.layout, coedit: true, mergeReview: true, python: true, pythonProjects: true,
        profiles:sync ? shared.manager.info() : undefined, sync:sync ? sync.list() : undefined,
        postgres: sources.postgres?.endpoint, mysql: sources.mysql?.endpoint, sql: true, database: true, pythonPackages: catalogId, presentation: shared.demo.snapshot(), messages, model: !role && Boolean(model), useDocker: !role && useDocker };
    });
    on('tile-moved', async ({ tile, x, y }) => {
      if (!['editor', 'console', 'chat'].includes(tile) ||
          ![x, y].every(n => Number.isFinite(n) && Math.abs(n) <= 5000)) return { error: 'Invalid position.' };
      await db.move(id, tile, { x, y });
      room.emit('tile-moved', { tile, x, y });
    });
    async function change(op) {
      if (role && !['save', 'create', 'move'].includes(op.action)) return { error: 'Ask the host to manage the archive.' };
      // Reapply independent file saves after a concurrent commit. Never rebase a tree edit.
      for (let attempt = 0; attempt < 5; attempt++) {
        const w = await db.workspace(id);
        if (!socket.connected) return;
        const current = readProject(w);
        if (op.action === 'save') {
          // Package changes target a specific project snapshot, including the file path.
          if (op.seq !== undefined && op.seq !== current.seq)
            return { error: 'The project changed. Review the latest requirements before saving.' };
          const file = script(current, op.id);
          if (!file || op.revision !== file.revision) {
            return { conflict: true, project: current, code: file?.code, revision: file?.revision };
          }
          op.id = file.id;
          if (editing.active(op.id)) return { error: 'This file is being co-edited. Save a copy or join Co-edit.' };
        }
        try {
          const result = editProject(current, op, w.tenantId === user.id);
          if (op.action === 'archive' && result.project.entries.some(e => e.archive && editing.active(e.id)))
            return { error: 'End co-editing before archiving this file.' };
          if (!await shared.history.commit(socket, w, result.project, op.action)) continue;
          if (op.action === 'save') editing.forget(op.id);
          if (op.action === 'archive') {
            for (const entry of result.project.entries) if (entry.archive) editing.forget(entry.id);
          }
          const file = script(result.project, op.id);
          room.emit('saved', { project: result.project }, socket);
          return { ...result, revision: file?.revision };
        } catch (err) {
          if (err instanceof ProjectError) return { error: err.message };
          throw err;
        }
      }
      return { error: 'The project is busy. Save again.' };
    }
    on('save', ({ code, revision, fileId }) => write(() => change({ action: 'save', code, revision, id: fileId })));
    on('project', op => write(() => change(op)));
    const stale = 'The project changed. No database changes saved. Review the latest version and retry.';
    on('database', async payload => {
      const { action, seq, table, offset = 0, column = 0, text, allText, token, change } = payload;
      const allowed = async () => access.permitted(readProject(await db.workspace(id)), socket.data, action);
      const denied = { error: 'Database access denied. Ask the workspace owner.' };
      if (action === 'chunk') {
        if (!upload.accepts(token) || !await allowed()) return denied;
        return upload.chunk(payload);
      }
      if (action === 'cancel') { upload.clear(); importing?.abort(); return {}; }
      if (!await allowed()) return denied;
      if (action === 'start') {
        if (seq !== readProject(await db.workspace(id)).seq) return { error: stale };
        return upload.start(payload.size, seq);
      }
      const reading = action === 'inspect' || action === 'portable';
      if (!reading && action !== 'import' && action !== 'edit' && !['copy-page','copy-table','query'].includes(action)) return { error: 'Unknown database operation.' };
      const pool = reading ? browsing : running;
      const key = reading ? socket : id;
      if (pool.has(key) || pool.size >= 4) return { error: 'Database is busy. Try again shortly.' };
      pool.add(key);
      try {
        const project = readProject(await db.workspace(id));
        if (!access.permitted(project, socket.data, action)) return denied;
        if (!reading && seq !== project.seq) return { error: stale };
        const copying = action === 'copy-page' || action === 'copy-table';
        let page = copying && connector(payload)?.page(payload.preview);
        if (copying && !page) return { error: 'Refresh the external preview before copying.' };
        let source = '', params;
        if (action === 'query') {
          source = payload.source;
          try { checkCode(source); } catch { return { error: 'Invalid SQL.' }; }
          params = payload.params ?? [];
          if (!Array.isArray(params) || params.length > 256 ||
              !params.every(v => v === null || Number.isFinite(v) || (typeof v === 'string' && !v.includes('\0'))))
            return { error: 'Use a JSON array of up to 256 strings, numbers or nulls.' };
          if (payload.explain === true) source = 'EXPLAIN QUERY PLAN ' + source;
          else if (!params.length) params = undefined;
        }
        let path = action === 'import' && token ? upload.finish(token, seq) : undefined;
        if (token && !path) return { error: 'Incomplete CSV upload. Please retry.' };
        const start = Date.now();
        const controller = new AbortController();
        if (path || action === 'copy-table') importing = controller;
        try {
          if (action === 'copy-table') {
            const snapshot = await connector(payload).exportTable(payload.preview, controller.signal);
            if (snapshot.error) return snapshot;
            ({ path, page } = snapshot);
          }
          const result = await sql(source, controller.signal, { database: databaseFor(project), action, params,
            table, offset, column, change, text, allText, upload: path, page });
          if ((reading || (action === 'query' && !result.image)) && readProject(await db.workspace(id)).seq !== project.seq)
            return { error: stale };
          if (!result.ok) return { error: result.output };
          if (reading) return { view: result.view, database: result.portable, seq: project.seq, ms: Date.now() - start };
          if (result.image && !await persist(seq, result.image, controller.signal)) return { error: stale };
          if (action === 'query') return { tables: result.tables, output: result.output, ms: Date.now() - start };
          return { imported: result.imported, ms: Date.now() - start };
        } finally {
          if (importing === controller) importing = undefined;
          if (path) {
            await require('node:fs/promises').rm(path, { force: true, maxRetries: 3 });
          }
        }
      } finally { pool.delete(key); }
    });
    async function post(sender, message) {
      const doc = { _id: newId(), workspaceId: id, sender, message, timestamp: new Date().toISOString() };
      await db.insertMessage(doc);
      room.emit('chat-message', doc);
    }
    on('chat-message', async ({ text }) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 2000) return { error: 'Enter 1–2000 characters.' };
      const message = text.trim();
      if (role && /^@agent(\s|$)/i.test(message)) return { error: 'Only local members can use the agent.' };
      await post(user.email, message);
      if (!/^@agent(\s|$)/i.test(message)) return;
      if (thinking.has(id) || thinking.size >= 2) return { error: 'Assistant is busy. Try again soon.' };
      thinking.add(id);
      room.emit('thinking', true);
      try {
        const main = script(readProject(await db.workspace(id)));
        await post('Synvora Agent', main ? await assistant(model, message.slice(6).trim(), main.code)
          : 'The agent reads main.js in the project root. Create or restore that file first.');
      } finally {
        thinking.delete(id);
        room.emit('thinking', false);
      }
    });
    function stopRun({ runId }) {
      if (activeRun && activeRun.id === runId) activeRun.controller.abort();
    }
    on('stop-python', stopRun);
    on('stop-run', stopRun);
    on('execute', async ({ command, revision, fileId, stdin = '', runId, path, seq, extended = false, persistent = false }) => {
      if (role && command !== 'run') return { error: 'Guests can only run saved scripts.' };
      if (typeof command !== 'string' || !command.trim() || command.length > 4000) return { error: 'Invalid command.' };
      if (running.has(id) || running.size >= 4) return { error: 'Runner is busy. Try again shortly.' };
      running.add(id);
      try {
        const run = command.trim() === 'run';
        // A Stop request can arrive while the saved revision is loading.
        if (run && runId !== undefined && (typeof runId !== 'string' || runId.length > 64))
          return { error: 'Invalid run identifier.' };
        if (run) activeRun = { id: runId, controller: new AbortController() };
        const project = run && readProject(await db.workspace(id));
        const file = run && script(project, fileId);
        if (!socket.connected) return;
        if (run && (!file || revision !== file.revision || (path !== undefined && path !== file.path) ||
            !/\.(js|ts|py|sql)$/i.test(file.path) || /\.d\.ts$/i.test(file.path)))
          return { error: 'Review the saved JavaScript, TypeScript, Python or SQL file before running.' };
        const py = file && /\.py$/i.test(file.path);
        if (persistent && (persistent !== true || !file || !/\.(sql|py)$/i.test(file.path) || seq !== project.seq))
          return { error: stale };
        if (persistent && !access.permitted(project, socket.data, 'execute'))
          return { error: 'Database access denied. Ask the workspace owner for edit access.' };
        if (py && seq !== project.seq)
          return { error: 'Project files have changed. Review the latest saved files before running Python.' };
        if (py && typeof extended !== 'boolean') return { error: 'Invalid Python limits.' };
        if (py && (typeof stdin !== 'string' || stdin.length > 4000 || !stdin.isWellFormed() || stdin.includes('\0')))
          return { error: 'Use up to 4,000 characters of text for Python input.' };
        const source = file ? file.code : command;
        function broadcast(event, data, latest = project) {
          if (!persistent) return room.emit(event, data);
          for (const peer of clients) {
            if (access.level(latest, peer.data) === 'none') continue;
            if (peer !== socket && [project, latest].some(p =>
              access.limits(p, peer.data).length || access.limits(p, socket.data).length)) continue;
            if (peer === socket || (access.rules(project).shareResults && access.rules(latest).shareResults &&
                access.level(project, peer.data) !== 'none')) peer.emit(event, { ...data, persistent: true });
          }
        }
        broadcast('command', { sender: user.email, command: file ? 'run ' + file.path + ' · v' + revision +
          (persistent ? ' · Project database' : '') : command });
        if (py || (file && /\.sql$/i.test(file.path))) {
          const signal = activeRun.controller.signal;
          const database = persistent ? databaseFor(project) : undefined;
          // Only saved, active files from the checked snapshot enter the interpreter.
          const entries = project.entries.filter(item => !item.archive)
            .map(({ path, folder, code }) => ({ path, folder, code }));
          const started = Date.now();
          const { image, ...result } = py
            ? await python(source, file.path, stdin, signal, { entries, extended, database })
            : await sql(source, signal, { database });
          if (persistent && result.ok) {
            if (image && !await persist(seq, image, signal)) {
              socket.emit('output', { ok: false, output: stale });
              return { runOk: false };
            }
            result.databaseStatus = (image ? 'Project database saved' : 'Project database unchanged') + ' · ' + (Date.now() - started) + ' ms';
          }
          if (persistent) {
            const latest = readProject(await db.workspace(id));
            if (latest.seq === seq || (image && latest.seq === seq + 1 && latest.databaseRef?.id === image.id))
              broadcast('output', result, latest);
            else { socket.emit('output', { ok: false, output: stale }); return { runOk: false }; }
          } else room.emit('output', result);
          return { runOk: result.ok };
        }
        const ts = file && /\.ts$/i.test(file.path);
        const result = ts ? await javascript(source, false, false, true)
          : useDocker && !role ? await docker(id, file ? 'node' : 'bash', source) : await javascript(source, !file);
        room.emit('output', result);
      } finally { activeRun = undefined; running.delete(id); }
    });
  }
  // Never join an owner to a room, expose a review token, or grant direct SQL
  // access solely because the dashboard is open.
  async function saved(session) {
    if (!vault || session.revoked) return [];
    const owned = await db.list(session.user.id);
    return session.revoked ? [] : vault.directory(session.user.id, owned);
  }
  function forOwner(session, id, mode) {
    const participant = { data:{ id, owner:true, user:session.user }, get connected() { return !session.revoked; } };
    return workspaceContext(participant, session.key, mode).shared.sync;
  }
  async function signIn(session) {
    const entries = await saved(session);
    const ids = new Set(entries.filter(link => link.autoStart && link.state === 'idle').map(link => link.workspace));
    for (const id of ids) {
      if (session.revoked) return;
      forOwner(session, id, 'signin');
    }
  }
  async function list(session) {
    const entries = await saved(session);
    return entries.map(entry => {
      const shared = rooms.get(entry.workspace);
      if (!shared?.sync || shared.actor.data.user.id !== session.user.id) return entry;
      const live = shared.sync.list().find(link => link.background && link.linkId === entry.linkId);
      if (!live) return entry;
      const { state, message, attempts, checked, updated, count, review } = live;
      return { ...entry, state, message, attempts, checked, updated, count,
        pending:review?.count, conflicts:review?.conflicts };
    });
  }
  async function control(session, body) {
    const { workspace, linkId, action, interval, autoStart, confirm } = body || {};
    if (!['refresh','resume','pause','stop','configure'].includes(action) ||
        typeof linkId !== 'string' || typeof workspace !== 'string' || (action === 'stop' && confirm !== true))
      return { error:'Choose a saved link and confirm the requested action.' };
    const entries = await saved(session);
    if (session.revoked || !entries.some(link => link.workspace === workspace && link.linkId === linkId))
      return { error:'This saved link is unavailable.' };
    const sync = forOwner(session, workspace, 'dashboard');
    const current = sync.list().find(link => link.background && link.linkId === linkId);
    if (!current) return { error:'Refresh the saved links.' };
    if (action === 'configure' && (body.expectedInterval !== current.interval || body.expectedAutoStart !== current.autoStart))
      return { error:'The schedule changed in another window. Review its current settings.' };
    if (current.review && ['pause','refresh'].includes(action)) return { error:'Open the workspace to review pending changes first.' };
    const result = await sync.request({ action, linkId, interval, autoStart });
    try {
      require('./audit').log(db.engineFile(), workspace, session.user.email, 'Table sync ' + action,
        result.error ? 'Failed' : 'Success');
    } catch { console.warn('Database activity unavailable.'); }
    return result;
  }
  function backgroundStatus(id, owner) {
    const shared = rooms.get(id);
    if (!shared?.sync || shared.actor.data.user.id !== owner) return;
    const links = shared.sync.list().filter(link => link.background);
    if (!links.length) return;
    if (links.some(link => link.review)) return 'Review sync';
    if (links.some(link => link.blocked || link.paused)) return 'Sync paused';
    if (links.some(link => link.state === 'retrying')) return 'Reconnecting';
    if (links.every(link => link.state === 'idle')) return 'Ready to sync';
    return links.length + ' background link' + (links.length === 1 ? '' : 's');
  }
  return { backgroundStatus, signIn, list, control };
}
module.exports = { registerWorkspace };
