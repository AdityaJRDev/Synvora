import { once } from 'node:events'
import { expect, test } from '@playwright/test'
import server from '../../backend/server.js'
import storage from '../../backend/config/db.js'

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function register(page, name, url = '/') {
  const response = await page.goto(url)
  await page.getByLabel('Email address').fill(name + '@example.org')
  await page.getByLabel('Password').fill('example-password')
  await button(page, 'Create account').click()
  await expect(button(page, 'Blank script')).toBeVisible()
  return response
}

test('dashboard defers editor downloads and revalidates the application shell', async ({ page }) => {
  const assets = []
  page.on('response', response => {
    if (response.url().includes('/assets/') && response.url().endsWith('.js')) assets.push(response)
  })
  const response = await register(page, 'initial-load')
  expect(response.headers()['cache-control']).toContain('no-cache')
  expect(assets.length).toBeGreaterThan(0)
  const initial = assets.map(item => item.url())
  expect(initial.some(url => /\/(Canvas|editor|parser)-/.test(url))).toBe(false)
  let bytes = 0
  for (const asset of assets) {
    expect(asset.headers()['cache-control']).toContain('immutable')
    bytes += (await asset.body()).length
  }
  expect(bytes).toBeLessThan(300000)
  await button(page, 'Blank script').click()
  await expect(page.locator('.cm-content')).toBeVisible()
  expect(assets.some(item => item.url().includes('/editor-'))).toBe(true)
})

test('a missing workspace bundle offers a reload without losing the saved project', async ({ page }) => {
  await register(page, 'bundle')
  const chunk = /\/assets\/Canvas-.*\.js/
  await page.route(chunk, route => route.fulfill({ status: 404, body: 'Missing asset' }))
  await button(page, 'Quiz scorer').click()
  await expect(page.getByText('Workspace could not load')).toBeVisible()
  await page.unroute(chunk)
  await button(page, 'Reload workspace').click()
  await expect(page.locator('.cm-content')).toContainText('const answers')
})

test('retry sync recovers a failed workspace snapshot on the same connection', async ({ browser }) => {
  const page = await browser.newPage()
  const db = storage.sqliteStore(':memory:')
  const read = db.messages
  let failures = 1
  db.messages = id => {
    if (failures-- > 0) throw new Error('Simulated transient read failure')
    return read(id)
  }
  const hub = server.createHub({ db })
  hub.server.listen(0, '127.0.0.1')
  await once(hub.server, 'listening')
  try {
    await register(page, 'retry', 'http://127.0.0.1:' + hub.server.address().port)
    await button(page, 'Quiz scorer').click()
    // Project creation is asynchronous. Capture the URL after entering the failed workspace.
    await expect(button(page, 'Retry sync')).toBeVisible()
    await expect(page).toHaveURL(/#.+$/)
    const workspace = page.url()
    await button(page, 'Retry sync').click()
    await expect(page.locator('.cm-content')).toContainText('const answers')
    await expect(page.locator('header')).toContainText('Live')
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(page.url()).toBe(workspace)
  } finally {
    // Release the browser context and its open transports before draining this test's HTTP server.
    try { await page.close() } finally { await hub.close() }
  }
})
