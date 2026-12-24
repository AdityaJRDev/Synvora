import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { createInterface } from 'node:readline'
import server from '../../backend/server.js'
import storage from '../../backend/config/db.js'

export async function startHub(port) {
  const hub = server.createHub({ db: storage.sqliteStore(':memory:'), port, teamLoopback: true })
  hub.server.listen(port, '127.0.0.1')
  await once(hub.server, 'listening')
  return hub
}

async function wslGuest(distro) {
  if (process.platform !== 'win32') throw new Error('Run the WSL test from Windows')
  const guest = spawn('wsl.exe', ['-d', distro, '--exec', process.env.SYNVORA_WSL_NODE || 'node', 'guest.js'], {
    cwd: fileURLToPath(new URL('.', import.meta.url)), windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
  })
  const lines = createInterface({ input: guest.stdout })
  const exited = new Promise(resolve => guest.once('close', resolve))
  let timeout
  try {
    await new Promise((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('WSL guest startup timed out')), 30000)
      guest.once('error', reject)
      exited.then(() => reject(new Error('WSL guest exited before startup')))
      lines.on('line', line => {
        if (line === 'Synvora guest ready on linux') {
          console.log('Team test running with a Windows host and a Linux guest over WSL loopback')
          resolve()
        }
      })
    })
    return { close: async () => {
      guest.stdin.end()
      if (await exited !== 0) throw new Error('WSL guest failed')
    } }
  } catch (error) {
    guest.kill()
    throw error
  } finally { clearTimeout(timeout) }
}

export default async function setup() {
  const host = await startHub(5098)
  try {
    const distro = process.env.SYNVORA_WSL_DISTRO
    const guest = await (distro ? wslGuest(distro) : startHub(5099))
    return async () => { await Promise.all([guest.close(), host.close()]) }
  } catch (error) {
    await host.close()
    throw error
  }
}
