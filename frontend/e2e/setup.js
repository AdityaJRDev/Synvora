import { once } from 'node:events'
import server from '../../backend/server.js'
import storage from '../../backend/config/db.js'

export default async function setup() {
  const hub = server.createHub({ db: storage.sqliteStore(':memory:'), port: 5098 })
  hub.server.listen(5098, '127.0.0.1')
  await once(hub.server, 'listening')
  return () => hub.close()
}
