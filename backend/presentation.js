// Keep one ephemeral selection per room. Each device runs its own approved snapshot.
function presentations(clients, newId) {
  let presenter;
  let current = null;
  function publish() {
    for (const peer of clients) peer.emit('presentation', current);
  }
  function clear() {
    if (!current) return;
    current = null;
    presenter = undefined;
    publish();
  }
  function change(socket, { action, id, seq, pageId, narrow }, project) {
    if (!socket.connected) return;
    if (action === 'start') {
      if (current) return { error: 'A demo is already running.' };
    } else {
      if (!current || id !== current.id) return { error: 'This demo has ended.' };
      if (action === 'stop' && (socket === presenter || socket.data.owner)) return clear();
      if (action !== 'select' || socket !== presenter) return { error: 'Only the presenter can change the demo.' };
    }
    if (seq !== project.seq) return { error: 'Review the latest project before presenting.' };
    const page = project.entries.find(f => f.id === pageId && !f.folder && !f.archive && /\.html$/i.test(f.path));
    if (!page || typeof narrow !== 'boolean') return { error: 'Choose a saved HTML page and screen size.' };
    presenter = socket;
    current = { id: current?.id || newId(), presenter: socket.data.user.email, seq, pageId, narrow };
    publish();
    return { id: current.id };
  }
  return { change, clear, snapshot: () => current, leave(socket) { if (socket === presenter) clear(); } };
}

module.exports = { presentations };
