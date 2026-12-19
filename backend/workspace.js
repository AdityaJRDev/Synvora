const { docker, javascript } = require('./runner');
const { readProject, editProject, ProjectError } = require('./project');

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

function registerWorkspace({ io, auth, db, newId, useDocker, model, issuePreview }) {
  const running = new Set();
  const thinking = new Set();
  io.use(async (socket, next) => {
    try {
      const session = auth.get(socket.request);
      const id = socket.handshake.auth?.workspace;
      if (!session || typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return next(new Error('Access denied'));
      const w = await db.workspace(id);
      if (!w || (w.tenantId !== session.user.id && !w.members.includes(session.user.id))
          || !auth.get(socket.request)) return next(new Error('Access denied'));
      socket.data = { id, user: session.user };
      socket.join('session:' + session.key);
      next();
    } catch { next(new Error('Workspace unavailable')); }
  });

  io.on('connection', socket => {
    const { user, id } = socket.data;
    socket.join(id);
    const room = io.to(id);
    function presence() {
      const clients = io.sockets.adapter.rooms.get(id) || [];
      room.emit('presence', [...new Set([...clients].map(key => io.sockets.sockets.get(key)?.data.user.email).filter(Boolean))]);
    }
    presence();
    socket.on('disconnect', presence);
    let count = 0;
    let since = Date.now();
    function on(event, handler) {
      socket.on(event, async (payload, callback) => {
        const ack = typeof callback === 'function' ? callback : () => {};
        if (Date.now() - since > 10000) { count = 0; since = Date.now(); }
        if (++count > 120) return ack({ error: 'Slow down for a few seconds.' });
        try { ack(await handler(payload ?? {}) || {}); }
        catch (error) {
          console.error(event, error.message);
          ack({ error: 'Workspace operation failed.' });
        }
      });
    }
    on('preview-session', issuePreview);
    on('snapshot', async () => {
      const workspace = await db.workspace(id);
      const project = readProject(workspace);
      const main = script(project);
      return { project, code: main?.code, revision: main?.revision, layout: workspace.layout,
        messages: await db.messages(id), model: Boolean(model), useDocker };
    });
    on('tile-moved', async ({ tile, x, y }) => {
      if (!['editor', 'console', 'chat'].includes(tile) ||
          ![x, y].every(n => Number.isFinite(n) && Math.abs(n) <= 5000)) return { error: 'Invalid position.' };
      await db.move(id, tile, { x, y });
      room.emit('tile-moved', { tile, x, y });
    });
    async function change(op) {
      // Reapply independent file saves after a concurrent commit. Never rebase a tree edit.
      for (let attempt = 0; attempt < 5; attempt++) {
        const w = await db.workspace(id);
        const current = readProject(w);
        if (op.action === 'save') {
          const file = script(current, op.id);
          if (!file || op.revision !== file.revision) {
            return { conflict: true, project: current, code: file?.code, revision: file?.revision };
          }
          op.id = file.id;
        }
        try {
          const result = editProject(current, op, w.tenantId === user.id);
          if (!await db.saveProject(id, w.project, result.project)) continue;
          const file = script(result.project, op.id);
          socket.to(id).emit('saved', { project: result.project });
          return { ...result, revision: file?.revision };
        } catch (err) {
          if (err instanceof ProjectError) return { error: err.message };
          throw err;
        }
      }
      return { error: 'The project is busy. Save again.' };
    }
    on('save', ({ code, revision, fileId }) => change({ action: 'save', code, revision, id: fileId }));
    on('project', change);
    async function post(sender, message) {
      const doc = { _id: newId(), workspaceId: id, sender, message, timestamp: new Date().toISOString() };
      await db.insertMessage(doc);
      room.emit('chat-message', doc);
    }
    on('chat-message', async ({ text }) => {
      if (typeof text !== 'string' || !text.trim() || text.length > 2000) return { error: 'Enter 1–2000 characters.' };
      const message = text.trim();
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
    on('execute', async ({ command, revision, fileId }) => {
      if (typeof command !== 'string' || !command.trim() || command.length > 4000) return { error: 'Invalid command.' };
      if (running.has(id) || running.size >= 4) return { error: 'Runner is busy. Try again shortly.' };
      running.add(id);
      try {
        const run = command.trim() === 'run';
        const file = run && script(readProject(await db.workspace(id)), fileId);
        if (run && (!file || revision !== file.revision || !/\.js$/i.test(file.path)))
          return { error: 'Open a saved JavaScript file and review it before running.' };
        const source = file ? file.code : command;
        room.emit('command', { sender: user.email, command: file ? 'run ' + file.path + ' · v' + revision : command });
        const result = useDocker ? await docker(id, file ? 'node' : 'bash', source) : await javascript(source, !file);
        room.emit('output', result);
      } finally { running.delete(id); }
    });
  });
}
module.exports = { registerWorkspace };
