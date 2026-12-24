// Optional Linux half of the Windows/WSL team test. No LAN listener or persistent database.
import process from 'node:process'
import { startHub } from './setup.js'

const hub = await startHub(5099)
console.log('Synvora guest ready on ' + process.platform)
process.stdin.resume()
process.stdin.once('end', async () => {
  await hub.close()
})
// Bound the lifetime even if the Windows test process is interrupted and stdin stays open.
setTimeout(() => process.exit(1), 180000).unref()
