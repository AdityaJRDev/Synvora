import { test, expect } from '@playwright/test'
import { createServer, connect } from 'node:net'
import { once } from 'node:events'
import process from 'node:process'
import { createRequire } from 'node:module'
import { createRelay } from '../../relay/server.mjs'

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function register(page, name, url = '/') {
  await page.goto(url)
  await page.getByLabel('Email address').fill(name + '@example.org')
  await page.getByLabel('Password').fill('example-password')
  await button(page, 'Create account').click()
  await expect(button(page, 'Join team')).toBeVisible()
}

test('two local services pair, watch typing, save, preview, chat and stop', async ({ page, browser }, info) => {
  const guest = await browser.newPage()
  const errors = []
  for (const client of [guest, page]) client.on('pageerror', e => errors.push(e.message))
  await register(page, 'team-host')
  await register(guest, 'team-guest', process.env.SYNVORA_TEST_GUEST_URL)
  await button(page, 'Campus events').click()
  await button(page, 'Share').click()
  await button(page, 'Start sharing').click()
  await page.getByLabel('Guest role').selectOption('editor')
  await button(page, 'Create invite').click()
  const invitation = await page.getByLabel(/One-time editor invite/).inputValue()
  await join(guest, invitation)
  await expect(guest.locator('header')).toContainText('Waiting for host approval')
  await expect(guest.locator('.cm-content')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('approve.png'), mask: [page.locator('.teamPanel')] })
  await button(page, 'Approve').click()
  await button(page, 'Close').click()
  await expect(guest.locator('header')).toContainText('2 online')
  await expect(guest.locator('header')).toContainText('Campus events')
  await button(guest, 'Canvas').click()
  await expect(button(guest, 'My layout')).toBeVisible()
  await guest.locator('.chat .handle').press('ArrowLeft')
  await expect.poll(() => guest.locator('.chat').evaluate(el => el.offsetLeft)).toBe(719)
  await button(guest, 'Editor').click()
  expect(guest.url()).toBe(process.env.SYNVORA_TEST_GUEST_URL + '/')
  await button(guest, 'Preview').click()
  await expect(guest.frameLocator('iframe').locator('article')).toHaveCount(3, { timeout: 12000 })
  await button(guest, 'Present').click()
  await button(guest, 'Present saved site').click()
  await button(page, 'Follow demo').click()
  await button(page, 'Follow saved site').click()
  await expect(page.frameLocator('iframe').locator('article')).toHaveCount(3, { timeout: 12000 })
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath('demo.png') })
  await button(page, 'End for all').click()
  await expect(guest.locator('iframe')).toHaveCount(0)
  for (const client of [page, guest]) await client.getByTitle('Dismiss', { exact: true }).click()
  await button(guest, 'Open main.js').click()
  await button(guest, 'Share typing').click()
  await guest.locator('.cm-content').click()
  await guest.keyboard.press('Control+a')
  await guest.keyboard.insertText('console.log("Remote edit")')
  await button(page, 'Watch live').click()
  await expect(page.locator('.cm-content')).toContainText('Remote edit')
  await expect(page.locator('.cm-content')).toHaveAttribute('contenteditable', 'false')
  await guest.keyboard.insertText(' // changes')
  await expect(page.locator('.cm-content')).toContainText('// changes')
  await page.screenshot({ path: info.outputPath('watch.png') })
  await button(guest, 'Run').click()
  await expect(page.locator('.output pre')).toHaveText('Remote edit')
  await expect(button(page, 'Stop watching')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('// changes')
  await guest.getByLabel('Team message', { exact: true }).fill('Did it work?')
  await guest.getByLabel('Team message', { exact: true }).press('Enter')
  await expect(page.getByText('Did it work?')).toBeVisible()
  for (const client of [page, guest]) {
    await button(client, 'Co-edit').click()
    await expect(client.getByText('Synced', { exact: true })).toBeVisible()
    await client.locator('.cm-content').focus()
    await client.keyboard.press('Control+End')
  }
  await Promise.all([page.keyboard.insertText(' HOST'), guest.keyboard.insertText(' GUEST')])
  for (const client of [page, guest]) {
    await expect(client.locator('.cm-content')).toContainText('HOST')
    await expect(client.locator('.cm-content')).toContainText('GUEST')
    await expect(client.locator('.peerCaret')).toHaveCount(1)
    await expect(client.getByText('Synced', { exact: true })).toBeVisible()
  }
  await expect(guest.locator('.cm-content')).toHaveText(await page.locator('.cm-content').textContent())
  await page.screenshot({ path: info.outputPath('coedit.png') })
  await guest.getByTitle('Undo my edit').click()
  await expect(page.locator('.cm-content')).not.toContainText('GUEST')
  await expect(page.locator('.cm-content')).toContainText('HOST')
  await guest.getByTitle('Redo my edit').click()
  await expect(page.locator('.cm-content')).toContainText('GUEST')
  for (const client of [page, guest]) await button(client, 'Leave co-edit').click()
  await expect(page.locator('.cm-content')).toContainText('GUEST')
  await expect(guest.locator('.cm-content')).toContainText('HOST')
  await button(page, 'New file').click()
  await page.getByLabel('Project path').fill('total.ts')
  await button(page, 'Create').click()
  await button(guest, 'Open total.ts').click()
  await guest.locator('.cm-content').focus()
  await guest.keyboard.insertText('const n: number = 6; console.log("Team total", n * 7)')
  await button(guest, 'Run').click()
  await expect(page.getByLabel('Console output')).toContainText('Team total 42')
  await button(page, 'New file').click()
  await page.getByLabel('Project path').fill('lesson.py')
  await button(page, 'Create').click()
  await button(guest, 'Open lesson.py').click()
  for (const client of [page, guest]) {
    await button(client, 'Co-edit').click()
    await expect(client.getByText('Synced', { exact: true })).toBeVisible()
  }
  await guest.locator('.cm-content').focus()
  await guest.keyboard.insertText('print("Python team", len(input()))')
  await expect(page.locator('.cm-content')).toContainText('Python team')
  await button(guest, 'Program input').click()
  await guest.getByLabel('Python input lines').fill('private')
  await button(guest, 'Apply input').click()
  await button(guest, 'Run').click()
  await expect(page.getByLabel('Console output')).toContainText('Python team 7')
  await expect(page.getByLabel('Console output')).not.toContainText('private')
  for (const client of [page, guest]) await button(client, 'Leave co-edit').click()
  await button(page, 'Sharing').click()
  await button(page, 'Stop sharing').click()
  await expect(guest.locator('header')).toContainText('Session ended')
  await expect(page.locator('header')).toContainText('1 online')
  expect(errors).toEqual([])
  await guest.close()
})

// Drop only the test's loopback TCP connection. Both services keep running and
// still perform their own TLS handshake, pairing and session resumption.
async function interruptibleLink(invite) {
  const fields = invite.split('~')
  const host = '127.0.0.1'
  expect(fields[1]).toBe(host)
  const port = Number(fields[2])
  const connections = new Set()
  let offline = false
  const relay = createServer(client => {
    if (offline) return client.destroy()
    const upstream = connect(port, host)
    function close() {
      client.destroy()
      upstream.destroy()
      connections.delete(close)
    }
    connections.add(close)
    for (const socket of [client, upstream]) socket.on('error', close).on('close', close)
    client.pipe(upstream).pipe(client)
  })
  relay.listen(0, host)
  await once(relay, 'listening')
  fields[2] = relay.address().port
  function interrupt() {
    offline = true
    for (const close of connections) close()
  }
  return {
    invite: fields.join('~'), interrupt,
    reconnect() { offline = false },
    close() { interrupt(); relay.close() },
  }
}

async function join(guest, invitation) {
  await button(guest, 'Join team').click()
  await guest.getByLabel('Display name').fill('Sam')
  await guest.getByLabel('Invite code').fill(invitation)
  await button(guest, 'Request access').click()
}

test('Internet invite uses the chosen relay, recovers after relay loss and stops cleanly', async ({ page, browser }) => {
  const { WebSocketServer } = createRequire(new URL('../../backend/package.json', import.meta.url))('ws')
  const relay = createRelay(WebSocketServer)
  relay.server.listen(0, '127.0.0.1')
  await once(relay.server, 'listening')
  const url = 'ws://127.0.0.1:' + relay.server.address().port
  const guest = await browser.newPage()
  try {
    await register(page, 'internet-host')
    await register(guest, 'internet-guest', process.env.SYNVORA_TEST_GUEST_URL)
    await button(page, 'Blank script').click()
    await button(page, 'Share').click()
    await button(page, 'Internet').click()
    await button(page, 'Use another relay').click()
    const input = page.getByLabel('Synvora Relay address')
    await input.fill('https://example.org')
    await button(page, 'Start sharing').click()
    await expect(page.getByRole('alert')).toContainText('secure relay')
    await input.fill(url)
    await button(page, 'Start sharing').click()
    await expect(page.locator('.teamAddress')).toContainText(url)
    await page.getByLabel('Guest role').selectOption('editor')
    await button(page, 'Create invite').click()
    const invite = await page.getByLabel(/One-time editor invite/).inputValue()
    await button(guest, 'Join team').click()
    await guest.getByLabel('Display name').fill('Ari')
    await guest.getByLabel('Invite code').fill(invite)
    await expect(guest.locator('.teamAddress')).toContainText(url)
    await button(guest, 'Request access').click()
    await expect(page.locator('.guestList')).toContainText(/\d{6}/)
    const check = (await page.locator('.guestList').innerText()).match(/\d{6}/)[0]
    await expect(guest.locator('header')).toContainText('Waiting for host approval · ' + check)
    await button(page, 'Approve').click()
    await button(page, 'Close').click()
    for (const client of [page, guest]) {
      await button(client, 'Co-edit').click()
      await expect(client.getByText('Synced', { exact: true })).toBeVisible()
      await client.locator('.cm-content').focus()
      await client.keyboard.press('Control+End')
    }
    for (const ws of relay.sockets.clients) ws.terminate()
    await expect(guest.getByText(/Offline · edits kept/)).toBeVisible()
    await guest.keyboard.insertText('GUEST')
    await page.keyboard.insertText('HOST')
    for (const client of [page, guest]) {
      await expect(client.locator('.cm-content')).toContainText('HOST', { timeout: 15000 })
      await expect(client.locator('.cm-content')).toContainText('GUEST')
    }
    // After relay recovery, a guest can run and cancel Python on the same host.
    for (const client of [page, guest]) {
      await expect(client.getByText('Synced', { exact: true })).toBeVisible()
      await button(client, 'Leave co-edit').click()
    }
    await button(page, 'New file').click()
    await page.getByLabel('Project path').fill('relay.py')
    await button(page, 'Create').click()
    await button(guest, 'Open relay.py').click()
    await button(guest, 'Packages').click()
    await button(guest, 'Install more-itertools').click()
    await expect(guest.getByText('Installed more-itertools from the offline cache.')).toBeVisible()
    await button(guest, 'Close packages').click()
    await expect(button(page, 'Open requirements.txt')).toBeVisible()
    await guest.locator('.cm-content').focus()
    await guest.keyboard.insertText('while True: pass')
    await button(guest, 'Run').click()
    await expect(page.getByLabel('Console output')).toContainText('run relay.py')
    await expect(button(page, 'Stop')).toHaveCount(0)
    await button(guest, 'Stop').click()
    await expect(page.getByLabel('Console output')).toContainText('Python execution stopped.')
    // The host broadcasts output before the guest receives its execute acknowledgement.
    // Until then the guest editor is read-only and a second run can replay v1.
    await expect(button(guest, 'Run')).toBeEnabled()
    const editor = guest.getByLabel('Code editor for relay.py')
    await editor.focus()
    await guest.keyboard.press('Control+a')
    await guest.keyboard.insertText('from math import factorial\nfrom more_itertools import first\nprint("Relay result", first([factorial(5)]))\nopen("shared.txt", "w").write("Hello from the relay")')
    await expect(editor).toContainText('factorial(5)')
    await expect(button(guest, 'Save')).toBeEnabled()
    await button(guest, 'Run').click()
    await expect(page.getByLabel('Console output')).toContainText('run relay.py · v2')
    await expect(page.getByLabel('Console output')).toContainText('Relay result 120')
    await button(page, 'Review files (1)').click()
    await expect(page.getByLabel('Generated file contents')).toHaveText('Hello from the relay')
    await button(page, 'Add to project').click()
    await expect(page.getByText('Added shared.txt to the project.')).toBeVisible()
    await button(page, 'Close results').click()
    await button(guest, 'Open shared.txt').click()
    await expect(guest.locator('.cm-content')).toHaveText('Hello from the relay')
    await button(page, 'Sharing').click()
    await button(page, 'Stop sharing').click()
    await expect(guest.locator('header')).toContainText('Session ended')
    await expect.poll(() => relay.rooms.hosts.size).toBe(0)
  } finally {
    relay.close()
    await guest.close()
  }
})

test('a disconnected guest merges pending edits, then loses access when removed', async ({ page, browser }) => {
  const guest = await browser.newPage()
  let link
  try {
    await register(page, 'resume-host')
    await register(guest, 'resume-guest', process.env.SYNVORA_TEST_GUEST_URL)
    await button(page, 'Blank script').click()
    await button(page, 'Share').click()
    await button(page, 'Start sharing').click()
    await page.getByLabel('Guest role').selectOption('editor')
    await button(page, 'Create invite').click()
    link = await interruptibleLink(await page.getByLabel(/One-time editor invite/).inputValue())
    await join(guest, link.invite)
    await expect(page.locator('.guestList')).toContainText(/\d{6}/)
    const check = (await page.locator('.guestList').innerText()).match(/\d{6}/)[0]
    await expect(guest.locator('header')).toContainText('Waiting for host approval · ' + check)
    await button(page, 'Approve').click()
    await button(page, 'Close').click()
    for (const client of [page, guest]) {
      await button(client, 'Co-edit').click()
      await expect(client.getByText('Synced', { exact: true })).toBeVisible()
      await client.locator('.cm-content').focus()
      await client.keyboard.press('Control+End')
    }
    const original = await page.locator('.cm-content').textContent()
    link.interrupt()
    await expect(guest.getByText(/Offline · edits kept/)).toBeVisible()
    await guest.keyboard.insertText('GUEST')
    await page.keyboard.insertText('HOST')
    await expect(page.locator('.cm-content')).toHaveText(original + 'HOST')
    await expect(guest.locator('.cm-content')).toHaveText(original + 'GUEST')
    await expect(page.getByText('Synced', { exact: true })).toBeVisible()
    link.reconnect()
    for (const client of [guest, page]) {
      await expect(client.locator('.cm-content')).toHaveText(original + 'HOSTGUEST', { timeout: 15000 })
      await expect(client.getByText('Synced', { exact: true })).toBeVisible()
    }
    link.interrupt()
    await expect(guest.getByText(/Offline · edits kept/)).toBeVisible()
    for (const [client, text] of [[guest, 'guest replacement'], [page, 'host replacement']]) {
      await client.locator('.cm-content').focus()
      await client.keyboard.press('Control+a')
      await client.keyboard.insertText(text)
    }
    await expect(page.getByText('Synced', { exact: true })).toBeVisible()
    link.reconnect()
    const review = guest.getByRole('dialog', { name: 'Review changes' })
    await expect(review).toBeVisible({ timeout: 15000 })
    await expect(review.getByLabel('Your draft')).toHaveText('guest replacement')
    await expect(review.getByLabel('Merged result')).toHaveValue('host replacement')
    await review.getByLabel('Merged result').fill('reviewed together')
    await button(guest, 'Save merge').click()
    for (const client of [guest, page]) {
      await expect(client.locator('.cm-content')).toHaveText('reviewed together')
      if (client === guest) continue
      await button(client, 'Leave co-edit').click()
    }
    await button(page, 'Sharing').click()
    await button(page, 'Remove').click()
    await expect(guest.locator('header')).toContainText('Session ended')
    await expect(page.locator('header')).toContainText('1 online')
    await button(page, 'Close').click()
    await page.getByLabel('Team message', { exact: true }).fill('After removal')
    await page.getByLabel('Team message', { exact: true }).press('Enter')
    await expect(page.getByText('After removal')).toBeVisible()
    await button(page, 'Sharing').click()
    await button(page, 'Stop sharing').click()
    await page.reload()
    await expect(page.locator('.cm-content')).toHaveText('reviewed together')
    await expect(guest.getByText('After removal')).toHaveCount(0)
  } finally {
    link?.close()
    await guest.close()
  }
})

test('a declined invite stays invalid and unsent work survives exhausted reconnect attempts', async ({ page, browser }) => {
  // Exercise the real Socket.IO retry budget with both services running.
  test.setTimeout(100000)
  const guest = await browser.newPage()
  let link
  try {
    await register(page, 'long-outage-host')
    await register(guest, 'long-outage-guest', process.env.SYNVORA_TEST_GUEST_URL)
    await button(page, 'Blank script').click()
    await button(page, 'Share').click()
    await button(page, 'Start sharing').click()
    await button(page, 'Create invite').click()
    const declined = await page.getByLabel(/One-time viewer invite/).inputValue()
    await join(guest, declined)
    await button(page, 'Decline').click()
    await expect(guest.getByRole('alert')).toContainText('declined')
    await expect(guest.locator('.cm-content')).toHaveCount(0)
    await button(guest, 'Back to workspaces').click()
    await join(guest, declined)
    await expect(guest.getByRole('alert')).toContainText('expired invite')
    await expect(guest.locator('.cm-content')).toHaveCount(0)
    await button(guest, 'Back to workspaces').click()

    await page.getByLabel('Guest role').selectOption('editor')
    await button(page, 'Create invite').click()
    link = await interruptibleLink(await page.getByLabel(/One-time editor invite/).inputValue())
    await join(guest, link.invite)
    await button(page, 'Approve').click()
    await button(page, 'Close').click()
    await button(guest, 'Co-edit').click()
    await expect(guest.getByText('Synced', { exact: true })).toBeVisible()
    link.interrupt()
    await expect(guest.getByText(/Offline · edits kept/)).toBeVisible()
    await guest.locator('.cm-content').focus()
    await guest.keyboard.press('Control+a')
    await guest.keyboard.insertText('unsent field notes')
    await expect(guest.locator('header')).toContainText('Session ended', { timeout: 65000 })
    await expect(guest.getByRole('alert')).toContainText('Request a new invite')
    await button(guest, 'Keep as draft').click()
    guest.once('dialog', dialog => dialog.accept())
    await guest.getByTitle('All workspaces').click()
    await expect(button(guest, 'Drafts · 1')).toBeVisible()
    await guest.reload()
    await button(guest, 'Drafts · 1').click()
    await button(guest, 'Recover as new workspace').click()
    await expect(guest.locator('.cm-content')).toHaveText('unsent field notes')
    await page.reload()
    await expect(page.locator('.cm-content')).toBeVisible()
    await expect(page.locator('.cm-content')).not.toContainText('unsent field notes')
  } finally {
    link?.close()
    await guest.close()
  }
})
