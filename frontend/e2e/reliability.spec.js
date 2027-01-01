import { once } from 'node:events'
import { expect, test } from '@playwright/test'
import server from '../../backend/server.js'
import storage from '../../backend/config/db.js'
import manifest from '../package.json' with { type: 'json' }

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function register(page, name, url = '/') {
  const response = await page.goto(url)
  await page.getByLabel('Email address').fill(name + '@example.org')
  await page.getByLabel('Password').fill('example-password')
  await button(page, 'Create account').click()
  await expect(button(page, 'Blank script')).toBeVisible()
  return response
}

test('Help identifies the running build and warns about a stale or unavailable service', async ({ page }) => {
  await register(page, 'build-check')
  const dialog = page.getByRole('dialog', { name: 'Help and settings' })
  await button(page, 'Help and settings').click()
  await expect(dialog).toContainText('Synvora ' + manifest.version + ' · Browser')
  await expect(dialog).toContainText('Local service ' + manifest.version)
  await page.keyboard.press('Escape')
  await page.route('**/api/health', route => route.fulfill({
    json: { ok: true, service: 'synvora-workspace', version: '1.0.0-rc.2' },
  }))
  await page.keyboard.press('F1')
  await expect(dialog.getByRole('alert')).toContainText('Local service 1.0.0-rc.2 differs')
  await page.keyboard.press('Escape')
  await page.route('**/api/health', route => route.abort())
  await page.keyboard.press('F1')
  await expect(dialog.getByRole('status')).toContainText('version unavailable')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await expect(dialog.getByLabel('Search help')).toBeFocused()
})

test('reopening a named example keeps the original distinct from new copies', async ({ page }) => {
  await register(page, 'starter-copy')
  await button(page, 'Blank script').click()
  await page.locator('.cm-content').focus()
  await page.keyboard.insertText('const saved = 42')
  await button(page, 'Save').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByTitle('All workspaces').click()
  for (const n of [2, 3]) {
    await button(page, 'New copy · Blank script').click()
    await expect(page.locator('header')).toContainText('Blank script (' + n + ')')
    await expect(page.locator('.cm-content')).toHaveText('')
    await page.getByTitle('All workspaces').click()
  }
  const saved = page.getByRole('group', { name: 'Saved workspaces' })
  await expect(saved.getByRole('button', { name:/ Owner$/ })).toHaveCount(3)
  await saved.getByText('Blank script', { exact: true }).click()
  await expect(page.locator('.cm-content')).toHaveText('const saved = 42')
})

test('dashboard defers editor downloads and revalidates the application shell', async ({ page }) => {
  const assets = []
  page.on('response', response => {
    if (response.url().includes('/assets/') && response.url().endsWith('.js')) assets.push(response)
  })
  const response = await register(page, 'initial-load')
  expect(response.headers()['cache-control']).toContain('no-cache')
  expect(assets.length).toBeGreaterThan(0)
  const initial = assets.map(item => item.url())
  expect(initial.some(url => /\/(Canvas|editor|parser|modes)-/.test(url))).toBe(false)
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

test('a missing Git chunk leaves an unsaved workspace editable and the dashboard usable', async ({ page }) => {
  await register(page, 'missing-tool')
  await page.route(/\/assets\/Git-.*\.js/, route => route.abort())
  await button(page, 'Blank script').click()
  const editor = page.locator('.cm-content')
  await editor.focus()
  await page.keyboard.insertText('const local = 1')
  await button(page, 'Git').click()
  await expect(page.getByRole('alert')).toContainText('Git is unavailable')
  await button(page, 'Dismiss').click()
  await expect(editor).toHaveText('const local = 1')
  await editor.press('Control+End')
  await page.keyboard.insertText('2')
  await button(page, 'Save').click()
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()
  await page.getByTitle('All workspaces').click()
  await button(page, 'Clone from GitHub').click()
  await expect(page.getByRole('alert')).toContainText('GitHub is unavailable')
  await button(page, 'Dismiss').click()
  await page.route(/\/assets\/SyncCenter-.*\.js/, route => route.abort())
  await button(page, 'Sync Center').click()
  await expect(page.getByRole('alert')).toContainText('Sync Center is unavailable')
  await button(page, 'Dismiss').click()
  await button(page, 'Blank script Owner').click()
  await expect(editor).toHaveText('const local = 12')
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
