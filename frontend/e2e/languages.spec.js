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
  await expect(page.getByRole('group', { name: 'Languages' }).getByRole('button')).toHaveCount(23)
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

test('find, edit and export Python, then import another source file', async ({ page }, info) => {
  await register(page, 'py-project')
  const search = page.getByLabel('Search languages')
  await search.fill('not-a-language')
  await expect(page.getByText('No matching languages.')).toBeVisible()
  await search.fill('py')
  await expect(page.getByText('Run in Synvora', { exact: true })).toBeVisible()
  await page.getByLabel('Blank file').check()
  await expect(page.locator('dialog pre')).toHaveText('Empty file')
  await page.getByLabel('Blank file').uncheck()
  await button(page, 'Create Python project').click()
  await expect(page.locator('.cm-content')).toContainText('from statistics import mean')
  await expect(page.locator('.cm-content span').first()).toBeVisible()
  await button(page, 'Run').click()
  await expect(page.getByLabel('Console output')).toContainText('Daily average 3')
  await expect(page.getByLabel('Console output')).toContainText('Weekly total 15')
  await expect(button(page, 'Open report.json')).toHaveCount(0)
  await button(page, 'Review files (1)').click()
  await expect(page.getByLabel('Generated file contents')).toContainText('"total": 15')
  await page.screenshot({ path: info.outputPath('python-project.png') })
  await button(page, 'Add to project').click()
  await expect(page.getByText('Added report.json to the project.')).toBeVisible()
  await button(page, 'Close results').click()
  await expect(button(page, 'Open report.json')).toBeVisible()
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

test('Python can modify a temporary copy without replacing saved files or unsaved drafts', async ({ page }) => {
  await register(page, 'temporary-files')
  await page.getByLabel('Search languages').fill('Python')
  await button(page, 'Create Python project').click()
  const edit = async text => {
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(text)
  }
  await button(page, 'Open hours.csv').click()
  await edit('hours\n99')
  await button(page, 'Open main.py').click()
  await edit('print(open("hours.csv").read())\nopen("hours.csv","w").write("hours\\n20")')
  await page.getByLabel('Python limits').selectOption('extended')
  await button(page, 'Run').click()
  await expect(page.getByLabel('Console output')).toContainText('Mon,2')
  await button(page, 'Review files (1)').click()
  await expect(button(page, 'Add to project')).toBeDisabled()
  await expect(page.getByLabel('Generated file contents')).toContainText('20')
  await page.getByLabel('New project path').fill('results.csv')
  await button(page, 'Add to project').click()
  await expect(page.getByText('Added results.csv to the project.')).toBeVisible()
  await button(page, 'Close results').click()
  await button(page, 'Open hours.csv').click()
  await expect(page.locator('.cm-content')).toContainText('99')
  await button(page, 'Open results.csv').click()
  await expect(page.locator('.cm-content')).toContainText('20')
})

test('Python supports input, errors, stopping a loop and running again', async ({ page }, info) => {
  await register(page, 'python-input')
  await page.getByLabel('Search languages').fill('Python')
  await button(page, 'Create Python project').click()
  const output = page.getByLabel('Console output')
  const edit = async text => {
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(text)
  }
  await edit('name = input()\nscore = int(input())\nprint(f"{name} scored {score * 2}")')
  await page.keyboard.press('Control+Enter')
  await expect(output).toContainText('EOFError')
  await expect(output).toContainText('File "main.py", line 1')
  await page.getByTitle('Clear console').click()
  await button(page, 'Program input').click()
  await page.getByLabel('Python input lines').fill('Mira\n41')
  await button(page, 'Apply input').click()
  await button(page, 'Run').click()
  await expect(output).toContainText('Mira scored 82')
  await page.screenshot({ path: info.outputPath('python.png') })
  await edit('while True: pass')
  await button(page, 'Run').click()
  await button(page, 'Stop').click()
  await expect(output).toContainText('Python execution stopped.')
  await edit('print("Recovered", 7 * 9)')
  await button(page, 'Run').click()
  await expect(output).toContainText('Recovered 63')
  await page.reload()
  await button(page, 'Program input').click()
  await expect(page.getByLabel('Python input lines')).toHaveValue('')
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
    await expect(button(page, 'Run')).toHaveCount(['main.js', 'main.ts', 'main.py', 'query.sql'].includes(path) ? 1 : 0)
    if (path === 'query.sql') {
      await button(page, 'Run').click()
      await expect(page.getByRole('cell', { name: 'Sketchbook' })).toBeVisible()
    }
  }
  expect(errors).toEqual([])
})
