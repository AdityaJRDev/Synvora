import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'

const button = (page, name) => page.getByRole('button', { name, exact: true })

// Walk the actual tab order, including CodeMirror's keyboard escape. Never
// programmatically focus a target or click it to get past an inaccessible step.
async function reach(page, target, backwards = false) {
  await expect(target).toBeVisible({ timeout: 15000 })
  for (let i = 0; i < 60; i++) {
    if (await target.evaluate(el => document.activeElement === el)) {
      await expect(target).toBeInViewport()
      expect(await target.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none')).toBe(true)
      return
    }
    if (await page.locator('.cm-content:focus').count()) await page.keyboard.press('Escape')
    await page.keyboard.press(backwards ? 'Shift+Tab' : 'Tab')
  }
  await expect(target).toBeFocused()
}

test('keyboard-only first website works with contrast mode and a constrained viewport', async ({ page }) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 640, height: 480 })
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' })
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const press = key => page.keyboard.press(key)
  const activate = async (name, backwards) => {
    await reach(page, button(page, name), backwards)
    await press('Enter')
  }
  await page.goto('/')
  await reach(page, page.getByLabel('Email address'))
  await page.keyboard.type('keyboard-pilot@example.org')
  await press('Tab')
  await expect(page.getByLabel('Password')).toBeFocused()
  await page.keyboard.type('sample-password')
  await activate('Create account')
  await reach(page, button(page, 'Start walkthrough'))
  await press('F1')
  await expect(page.getByLabel('Search help')).toBeFocused()
  await page.keyboard.type('recover')
  await expect(page.getByText(/Open Drafts on the dashboard/)).toBeVisible()
  await press('Escape')
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(button(page, 'Start walkthrough')).toBeFocused()
  await press('Enter')
  await activate('Select title')
  await expect(page.getByLabel('Code editor for main.js')).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.getSelection().toString())).toBe('Robotics lab')
  await page.keyboard.type('Keyboard club')
  await press('Control+s')
  await activate('Preview saved site', true)
  await expect(page.frameLocator('iframe').getByText('Keyboard club')).toBeVisible({ timeout: 15000 })
  await activate('Export website')
  const file = page.waitForEvent('download')
  await activate('Source files (.zip)')
  const files = unzipSync(await readFile(await (await file).path()))
  expect(strFromU8(files['main.js'])).toContain('"Keyboard club"')
  await page.reload()
  await expect(page.locator('.cm-content')).toBeVisible()
  await press('F1')
  await activate('Show walkthrough')
  await expect(page.getByRole('region', { name: 'Website walkthrough' })).toContainText('Step 3 of 4')
})

test('F1 works on the first keypress as soon as the dashboard appears', async ({ page }) => {
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.goto('/')
  await page.getByLabel('Email address').fill('early-help@example.org')
  await page.getByLabel('Password').fill('sample-password')
  await button(page, 'Create account').click()
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt) await page.reload({ waitUntil: 'domcontentloaded' })
    await expect(page.getByLabel('Workspace name')).toBeVisible()
    await page.keyboard.press('F1')
    await expect(page.getByLabel('Search help')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
  }
})

test('manual preview avoids automatic reloads during edits on a throttled renderer', async ({ page }) => {
  test.setTimeout(90000)
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await session.send('Performance.enable')
  await page.goto('/')
  await page.getByLabel('Email address').fill('preview-performance@example.org')
  await page.getByLabel('Password').fill('sample-password')
  await button(page, 'Create account').click()
  const site = page.frameLocator('iframe')
  let loads = 0
  page.on('request', request => {
    if (request.url().includes('/__synvora_preview/')) loads++
  })
  for (const manual of [false, true]) {
    await expect(page.getByLabel('Workspace name')).toBeVisible()
    await page.keyboard.press('F1')
    await expect(page.getByLabel('Search help')).toBeFocused()
    await page.getByLabel('Manual refresh').setChecked(manual)
    await button(page, 'Start website walkthrough').click()
    await button(page, 'Preview').click()
    await expect(site.getByText('Robotics lab')).toBeVisible({ timeout: 15000 })
    const initial = loads
    await button(page, 'Select title').click()
    await expect(page.getByLabel('Code editor for main.js')).toBeFocused()
    let title = ''
    for (const word of ['Campus', ' coding', ' club']) {
      title += word
      await page.keyboard.insertText(word)
      // Pause beyond the automatic refresh debounce after each edit.
      if (manual) {
        await expect(page.getByText('Changes pending')).toBeVisible()
        await page.waitForTimeout(1000)
      } else {
        await expect(site.getByText(title, { exact: true })).toBeVisible({ timeout: 15000 })
      }
    }
    expect(loads - initial).toBe(manual ? 0 : 3)
    if (manual) {
      await expect(site.getByText('Robotics lab')).toBeVisible()
      await page.getByTitle('Reload preview').click()
    }
    await expect(site.getByText('Campus coding club')).toBeVisible({ timeout: 15000 })
    expect(loads - initial).toBe(manual ? 1 : 3)
    const { metrics } = await session.send('Performance.getMetrics')
    const heap = metrics.find(m => m.name === 'JSHeapUsedSize')
    console.log(manual ? 'Manual' : 'Automatic', 'preview loads after edits', loads - initial,
      'editor JS heap sample (MiB)', (heap.value / 1048576).toFixed(1))
    await button(page, 'Save').click()
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    await page.getByTitle('All workspaces').click()
  }
})
