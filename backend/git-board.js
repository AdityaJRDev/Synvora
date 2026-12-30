// An opt-in, temporary discussion. Editors never receive repository access.
// Keep the selected patch separate so feedback updates don't resend source.
const { randomUUID } = require('node:crypto');

function branchBoard(clients) {
  let board, patch, deciding;
  const notify = () => {
    for (const peer of clients)
      if (peer.data.role !== 'viewer') peer.emit('branch-update', { board:board || null });
  };
  function stop() {
    board = patch = undefined;
    notify();
  }
  function open({ branch, head }, file) {
    board = { id:randomUUID(), branch, head, proposals:[], reviews:[], file:file?.meta };
    patch = file?.patch;
    notify();
    return { notice:'Branch board shared with workspace editors.' };
  }
  function handle(user, body, validBranch) {
    if (body.action === 'read') return { board:board || null, patch };
    if (!board || board.id !== body.id) return { error:'The board changed. Reopen it before posting.' };
    const { message, target, decision } = body;
    if (typeof message !== 'string' || !message.trim() || message.length > 600)
      return { error:'Enter a message up to 600 characters.' };
    const entry = { author:user.email, message:message.trim() };
    if (body.action === 'propose') {
      if (!validBranch(target) || target === board.branch || board.proposals.some(p=>p.target === target))
        return { error:'Choose a different valid branch name.' };
      if (board.proposals.length >= 20) return { error:'Start a new board after 20 proposals.' };
      board.proposals.push({ ...entry, target, status:'Pending' });
    } else if (body.action === 'feedback' && board.file && ['Comment','Approve','Request changes'].includes(decision)) {
      if (board.reviews.length >= 40) return { error:'Start a new board after 40 reviews.' };
      board.reviews.push({ ...entry, decision });
    } else return { error:'Unknown board action.' };
    notify();
    return { ok:true };
  }
  async function decide({ body, state, check, create }) {
    const proposal = board?.proposals.find(p=>p.target === body.target);
    check(board && board.id === body.id && board.branch === state.branch && board.head === state.head &&
      proposal?.status === 'Pending' && !deciding, 'Branch or proposal changed. Refresh the board.');
    check(body.confirm === true && ['accept','decline'].includes(body.decision),'Confirm your decision.');
    deciding = true;
    try {
      if (body.decision === 'accept') await create();
      proposal.status = body.decision === 'accept' ? 'Created' : 'Declined';
      notify();
      return { notice:proposal.status + ' ' + body.target + '. The active branch is unchanged.' };
    } finally { deciding = false; }
  }
  return { handle, decide, open, close(body,check) {
    check(board && body.confirm === true && body.id === board.id,'Board changed. Confirm closing the current board.');
    stop();
  }, leave() {
    if (board && ![...clients].some(c => c.data.owner)) stop();
  }, invalidate() { if (board) stop(); } };
}
module.exports = { branchBoard };
