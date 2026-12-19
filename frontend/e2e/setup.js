import { once } from 'node:events'
import server from '../../backend/server.js'
import storage from '../../backend/config/db.js'

export default async function setup() {
  const hubs = await Promise.all([5098, 5099].map(async port => {
    const hub = server.createHub({ db: storage.sqliteStore(':memory:'), port, teamLoopback: true })
    hub.server.listen(port, '127.0.0.1')
    await once(hub.server, 'listening')
    return hub
  }))
  return async () => { await Promise.all(hubs.map(hub => hub.close())) }
}
