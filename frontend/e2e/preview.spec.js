import { test, expect } from '@playwright/test'
import { Buffer } from 'node:buffer'

async function openProject(page, user, files) {
  await page.goto('/')
  await page.getByLabel('Email address').fill(user + '@example.org')
  await page.getByLabel('Password').fill('project-password')
  await page.getByRole('button', { name: 'Create account' }).click()
  if (files) {
    const entries = Object.entries(files).map(([path, code]) => ({ path, code, folder: code === null }))
    await page.getByLabel('Import Synvora project').setInputFiles({
      name: 'demo.synvora.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ name: 'Demo', project: { version: 1, entries } })),
    })
  } else await page.getByRole('button', { name: 'Campus events' }).click()
  await expect(page.locator('.cm-content')).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByRole('button', { name: 'Preview', exact: true }).click()
  return page.frameLocator('iframe[title="Website preview"]')
}

async function edit(page, path, text) {
  await page.getByRole('button', { name: 'Open ' + path, exact: true }).click()
  await page.locator('.cm-content').click()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(text)
}

test('Campus events is interactive, refreshes drafts and can reload saved files', async ({ page }, info) => {
  const site = await openProject(page, 'campus')
  await expect(site.locator('article')).toHaveCount(3, { timeout: 12000 })
  await site.getByRole('combobox').selectOption('Arts')
  await expect(site.locator('article')).toHaveText([/Acoustic night/])
  await site.getByRole('searchbox').fill('Robotics')
  await expect(site.getByText('No events match your filters.')).toBeVisible()
  await site.getByRole('searchbox').clear()
  await site.getByRole('combobox').selectOption('All events')
  await page.getByLabel('Open styles/site.css', { exact: true }).click()
  await page.getByLabel('Open main.js', { exact: true }).click()
  await page.mouse.move(0, 0)
  await page.screenshot({ path: info.outputPath('preview.png') })
  await page.getByTitle('Phone width').click()
  await expect(site.locator('body')).toHaveCSS('background-color', 'rgb(21, 22, 27)')
  expect(await site.locator('body').evaluate(el => el.ownerDocument.defaultView.innerWidth)).toBe(375)
  await page.getByTitle('Expand preview').click()
  await page.getByTitle('Fit width').click()
  await expect.poll(() => site.locator('body').evaluate(el => el.ownerDocument.defaultView.innerWidth)).toBeGreaterThan(1000)
  await page.getByTitle('Restore split view').click()
  await edit(page, 'styles/site.css', 'body { background-color: rgb(42, 42, 42) }')
  await expect(site.locator('body')).toHaveCSS('background-color', 'rgb(42, 42, 42)')
  await edit(page, 'main.js', 'document.querySelector("h1").textContent="Draft"; console.log(65)')
  await expect(site.getByRole('heading', { name: 'Draft' })).toBeVisible()
  await page.getByText('Browser console').click()
  await expect(page.getByLabel('Preview output')).toContainText('65')
  await page.getByText('Live edits').click()
  await expect(site.locator('article')).toHaveCount(3)
  await page.getByTitle('Stop preview').click()
  await expect(page.locator('iframe')).toHaveCount(0)
  await page.getByText('Restart preview').click()
  await expect(site.locator('article')).toHaveCount(3)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(() => page.locator('.surface').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.getByTitle('Expand preview').click()
  await expect(site.getByRole('combobox')).toBeVisible()
  await page.screenshot({ path: info.outputPath('phone.png') })
  await page.getByTitle('Close preview').click()
  await expect(page.locator('.cm-content')).toContainText('Draft')
})

test('nested modules, local pages and clickable file diagnostics', async ({ page }) => {
  const site = await openProject(page, 'modules', {
    'index.html': '<h1>Loading</h1><a href="other.html">About</a><script type="module" src="app.js"></script>',
    'app.js': 'import { label } from "./lib/label.js"; document.querySelector("h1").textContent = label',
    lib: null,
    'lib/label.js': 'import { sum } from "../sum.js"; export const label = "Result " + sum(4, 5)',
    'sum.js': 'export const sum = (a, b) => a + b',
    'other.html': '<h2>Page two</h2>',
  })
  await expect(site.locator('h1')).toHaveText('Result 9', { timeout: 10000 })
  await site.getByText('About').click()
  await expect(site.locator('h2')).toHaveText('Page two')
  await page.getByLabel('Preview page').selectOption({ label: 'index.html' })
  await edit(page, 'sum.js', '// syntax error\nexport const = 5')
  await page.getByLabel('Open index.html', { exact: true }).click()
  await page.getByRole('button', { name: 'sum.js:2' }).click({ timeout: 8000 })
  await expect(page.locator('.cm-content')).toContainText('syntax error')
  await edit(page, 'sum.js', 'export const sum = () => { throw new Error("broken sum") }')
  await expect(page.getByLabel('Preview output')).toContainText('broken sum')
  await edit(page, 'app.js', 'import "./missing.js"')
  await expect(page.getByLabel('Preview output')).toContainText('Missing project file: missing.js')
  await edit(page, 'app.js', 'document.querySelector("h1").textContent = "Fixed"')
  await expect(site.locator('h1')).toHaveText('Fixed')
})

test('preview restricts host data, requests and popups, and caps console output', async ({ page, context }) => {
  const site = await openProject(page, 'bounded', {
    'index.html': '<output></output><script src="main.js"></script>',
    'main.js': [
      'const results = [typeof synvoraDesktop, typeof require]',
      'try { results.push(parent.document.title) } catch { results.push("isolated") }',
      'try { results.push(document.cookie) } catch { results.push("no cookies") }',
      'results.push(open("about:blank") ? "popup" : "blocked")',
      'fetch("/api/me").catch(() => {document.querySelector("output").textContent = results.join(",") + ",offline"})',
      'for (let i=0; i<500; i++) console.log(i)',
    ].join('\n'),
  })
  await expect(site.locator('output')).toHaveText('undefined,undefined,isolated,no cookies,blocked,offline')
  expect(context.pages()).toHaveLength(1)
  await page.getByText('Browser console').click()
  await expect(page.getByLabel('Preview output')).toContainText('Output limited')
  await expect(page.locator('.previewLine')).toHaveCount(101)
  const responses = []
  page.on('response', response => {
    if (new URL(response.url()).pathname === '/api/me') responses.push(response.status())
  })
  await edit(page, 'main.js', 'location.href = "/api/me"')
  await expect(page.getByText(/Navigation blocked/)).toBeVisible({ timeout: 8000 })
  expect(responses).toEqual([])
  await expect(page.locator('iframe')).toHaveCount(0)
})

test('a stalled script can be stopped without blocking the editor', async ({ page }) => {
  const site = await openProject(page, 'watchdog', {
    'index.html': '<p>Hello</p><script src="main.js"></script>',
    'main.js': 'const end = Date.now() + 12500; while (Date.now() < end) {}',
  })
  await expect(page.getByText(/Preview stopped responding/)).toBeVisible({ timeout: 9500 })
  await edit(page, 'main.js', 'document.querySelector("p").textContent="Back"')
  await page.getByText('Restart preview').click()
  // Use the same startup allowance as a fresh preview after Chromium retires a busy frame.
  await expect(site.locator('p')).toHaveText('Back', { timeout: 12000 })
})

test('a demo requires opt-in, excludes drafts and ends on save', async ({ page, context }) => {
  const site = await openProject(page, 'presenter', {
    'index.html': '<h1>Saved</h1><input>',
    'about.html': '<h1>About</h1>',
  })
  const button = (client, name) => client.getByRole('button', { name, exact: true })
  await edit(page, 'index.html', '<h1>Private</h1>')
  await expect(site.locator('h1')).toHaveText('Private')
  await button(page, 'Present').click()
  await button(page, 'Present saved site').click()
  await expect(site.locator('h1')).toHaveText('Saved')
  const peer = await context.newPage()
  await peer.goto(page.url())
  await button(peer, 'Follow demo').click()
  await expect(peer.locator('iframe')).toHaveCount(0)
  await button(peer, 'Follow saved site').click()
  const remote = peer.frameLocator('iframe')
  await expect(remote.locator('h1')).toHaveText('Saved')
  await expect(peer.getByLabel('Preview page')).toBeDisabled()
  await peer.getByTitle('Stop preview').click()
  await page.getByLabel('Preview page').selectOption({ label: 'about.html' })
  await expect(peer.getByLabel('Preview page').locator('option:checked')).toHaveText('about.html')
  await expect(peer.locator('iframe')).toHaveCount(0)
  await page.getByLabel('Preview page').selectOption({ label: 'index.html' })
  await peer.getByTitle('Start preview').click()
  await remote.getByRole('textbox').fill('Just me')
  await page.getByTitle('Phone width').click()
  await expect(peer.getByTitle('Phone width')).toHaveAttribute('aria-pressed', 'true')
  await expect(remote.getByRole('textbox')).toHaveValue('Just me')
  await expect(site.getByRole('textbox')).toHaveValue('')
  await page.getByLabel('Preview page').selectOption({ label: 'about.html' })
  await expect(remote.locator('h1')).toHaveText('About')
  await button(peer, 'Leave demo').click()
  await page.getByTitle('Fit width').click()
  await expect(peer.locator('iframe')).toHaveCount(0)
  await expect(button(page, 'Stop presenting')).toBeVisible()
  await button(peer, 'Follow demo').click()
  await button(peer, 'Follow saved site').click()
  await expect(remote.locator('h1')).toHaveText('About')
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+s')
  for (const client of [page, peer]) {
    await expect(client.getByText(/Demo ended/)).toBeVisible()
    await expect(client.locator('iframe')).toHaveCount(0)
    await expect(button(client, 'Follow demo')).toHaveCount(0)
  }
  await peer.close()
})

test('peer saves never run until this viewer loads them', async ({ page, context }) => {
  const site = await openProject(page, 'reviewer', { 'index.html': '<h1>Original</h1>' })
  await expect(site.locator('h1')).toHaveText('Original')
  const peer = await context.newPage()
  await peer.goto(page.url())
  await edit(peer, 'index.html', '<h1>Changed</h1><script>document.title="reviewed"</script>')
  await peer.keyboard.press('Control+s')
  await expect(page.getByText('Load changes')).toBeVisible()
  await expect(peer.locator('iframe')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toContainText('Changed')
  await expect(site.locator('h1')).toHaveText('Original')
  await page.getByText('Load changes').click()
  await expect(site.locator('h1')).toHaveText('Changed')
  await edit(page, 'index.html', '<h1>My draft</h1>')
  await expect(site.locator('h1')).toHaveText('My draft')
  await page.keyboard.press('Control+s')
  await expect(page.locator('.previewInfo')).toContainText('Saved v2')
  await expect(page.getByText('Load changes')).toHaveCount(0)
  await peer.getByRole('button', { name: 'Co-edit', exact: true }).click()
  await expect(peer.getByText('Synced')).toBeVisible()
  await peer.locator('.cm-content').focus()
  await peer.keyboard.press('Control+a')
  await peer.keyboard.insertText('<h1>Shared</h1>')
  await expect(page.getByText('Load changes')).toBeVisible()
  await expect(site.locator('h1')).toHaveText('My draft')
  await page.getByText('Load changes').click()
  await expect(site.locator('h1')).toHaveText('Shared')
  await peer.close()
})
