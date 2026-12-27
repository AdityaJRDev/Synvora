import { test, expect } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { readFile } from 'node:fs/promises'
import formats from '../../backend/languages.json' with { type: 'json' }

const button = (page, name) => page.getByRole('button', { name, exact: true })
async function register(page, id) {
  await page.goto('/')
  await page.getByLabel('Email address').fill(id + '@example.org')
  await page.getByLabel('Password').fill('temporary-password')
  await button(page, 'Create account').click()
  await button(page, 'Start by language').click()
}

test('TypeScript sample runs and shared updates run at the saved revision', async ({ page, context }, info) => {
  await register(page, 'ts-project')
  await expect(page.getByRole('group', { name: 'Languages' }).getByRole('button')).toHaveCount(22)
  await page.screenshot({ path: info.outputPath('languages.png') })
  await button(page, 'Create TypeScript project').click()
  await button(page, 'Run').click()
  await expect(page.getByLabel('Console output')).toContainText('Average temperature 30')
  await button(page, 'Co-edit').click()
  await expect(page.getByText('Synced')).toBeVisible()
  const peer = await context.newPage()
  await peer.goto(page.url())
  await button(peer, 'Co-edit').click()
  await expect(peer.getByText('Synced')).toBeVisible()
  await peer.locator('.cm-content').focus()
  await peer.keyboard.press('Control+a')
  await peer.keyboard.insertText('const score: number = 18; console.log(score * 3)')
  await expect(page.locator('.cm-content')).toContainText('score: number')
  await button(page, 'Run').click()
  await expect(page.getByLabel('Console output')).toContainText('54')
})

test('find, edit and export Python, then import another source file', async ({ page }) => {
  await register(page, 'py-project')
  const search = page.getByLabel('Search languages')
  await search.fill('not-a-language')
  await expect(page.getByText('No matching languages.')).toBeVisible()
  await search.fill('py')
  await expect(page.getByText('Edit and export', { exact: true })).toBeVisible()
  await page.getByLabel('Blank file').check()
  await expect(page.locator('dialog pre')).toHaveText('Empty file')
  await page.getByLabel('Blank file').uncheck()
  await button(page, 'Create Python project').click()
  await expect(page.locator('.cm-content')).toContainText('from statistics import mean')
  await expect(page.locator('.cm-content span').first()).toBeVisible()
  await expect(button(page, 'Run')).toHaveCount(0)
  const downloading = page.waitForEvent('download')
  await button(page, 'Export Python').click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('main.py')
  expect(await readFile(await file.path(), 'utf8')).toContain('Weekly total')
  await page.getByTitle('All workspaces').click()
  await page.getByLabel('Import source file').setInputFiles({
    name: 'example.go', mimeType: 'text/plain', buffer: Buffer.from('package main'),
  })
  await expect(page.getByLabel('Code editor for example.go')).toHaveText('package main')
  await expect(button(page, 'Run')).toHaveCount(0)
})

test('all starter samples can share a mixed project and keep their run controls', async ({ page }) => {
  await register(page, 'mixed-project')
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const entries = []
  for (const option of await page.getByRole('group', { name: 'Languages' }).getByRole('button').all()) {
    await option.click()
    const path = await page.locator('.languageSample strong').textContent()
    const code = await page.locator('.languageSample pre').textContent()
    expect(code.length).toBeGreaterThan(0)
    entries.push({ path, folder: false, code })
  }
  expect(entries).toHaveLength(new Set(Object.values(formats)).size)
  await button(page, 'Close languages').click()
  await page.getByLabel('Import Synvora project').setInputFiles({
    name: 'mixed.synvora.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ name: 'Mixed project', project: { version: 1, entries } })),
  })
  for (const { path, code } of entries) {
    await button(page, 'Open ' + path).click()
    await expect(page.getByLabel('Code editor for ' + path, { exact: true })).toHaveText(code, { useInnerText: true })
    await expect(button(page, 'Run')).toHaveCount(['main.js', 'main.ts'].includes(path) ? 1 : 0)
  }
  expect(errors).toEqual([])
})
