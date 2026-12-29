const { once } = require('node:events');
const { createHub } = require('../backend/server');
const { sqliteStore } = require('../backend/config/db');

async function start({ database, key, teamLoopback, vaultKey }) {
  const hub = createHub({ db: sqliteStore(database), desktopKey: key, teamLoopback, vaultKey });
  hub.server.listen(0, '127.0.0.1');
  await once(hub.server, 'listening');
  process.parentPort.once('message', async () => {
    await hub.close();
    process.exit(0);
  });
  process.parentPort.postMessage({ port: hub.server.address().port });
}

process.parentPort.once('message', ({ data }) => {
  start(data).catch(error => {
    process.parentPort.postMessage({ error: error.message });
    process.exitCode = 1;
  });
});
