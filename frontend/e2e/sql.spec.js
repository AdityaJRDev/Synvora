import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'

const button = (page, name) => page.getByRole('button', { name, exact: true })

async function start(page, name) {
  await page.goto('/')
  await page.getByLabel('Email address').fill(name + '@example.org')
  await page.getByLabel('Password').fill('temporary-password')
  await button(page, 'Create account').click()
  await button(page, 'Start by language').click()
  await page.getByLabel('Search languages').fill('SQL')
  await button(page, 'Create SQL project').click()
  await expect(page.getByLabel('Code editor for query.sql')).toBeVisible()
}

async function run(page, text) {
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText(text)
  await expect(button(page, 'Save')).toBeEnabled()
  await page.keyboard.press('Control+Enter')
}

test('SQL results are shared and filtered CSV can feed a saved Python script', async ({ page, context }, info) => {
  await start(page, 'store-sales')
  const peer = await context.newPage()
  await peer.goto(page.url())
  await expect(peer.getByLabel('Code editor for query.sql')).toBeVisible()
  await button(page, 'Run').click()
  for (const client of [page, peer]) {
    await expect(client.getByRole('row').nth(1)).toHaveText('Notebook280')
  }
  await page.screenshot({ path: info.outputPath('sql.png') })
  await button(page, 'Explore & export').click()
  await page.getByLabel('Filter rows').fill('sketch')
  await expect(page.getByLabel('Filtered results').getByRole('row')).toHaveCount(2)
  await button(page, 'Add to project').click()
  await expect(page.getByText('Added result-3.csv to the project.')).toBeVisible()
  await expect(button(page, 'Add to project')).toBeDisabled()
  await button(page, 'Close SQL results').click()
  await button(peer, 'Open result-3.csv').click()
  await expect(peer.locator('.cm-content')).toContainText('Sketchbook')
  await button(peer, 'New file').click()
  await peer.getByLabel('Project path').fill('report.py')
  await button(peer, 'Create').click()
  await expect(peer.getByLabel('Code editor for report.py')).toBeVisible()
  await run(peer, 'import csv\nprint("Report", next(csv.DictReader(open("result-3.csv")))["revenue"])')
  await expect(page.getByLabel('Console output')).toContainText('Report 30', { timeout: 12000 })
  await peer.close()
})

test('SQL supports multiple results, CSV quoting, errors and stopping a long query', async ({ page }) => {
  await start(page, 'sql-tools')
  await run(page, `SELECT 1 WHERE 0; SELECT '=4+1' AS "=name", 'a,"b"' AS label, NULL AS blank`)
  await expect(page.getByText('No rows to show.')).toBeVisible()
  await page.getByLabel('Result table').selectOption('1')
  await button(page, 'Explore & export').click()
  const download = page.waitForEvent('download')
  await button(page, 'Export CSV').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('result-2.csv')
  expect(await readFile(await file.path(), 'utf8')).toBe(`"'=name","label","blank"\r\n"'=4+1","a,""b""",\r\n`)
  await button(page, 'Close SQL results').click()
  await run(page, 'SELECT * FROM sales')
  await expect(page.getByLabel('Console output')).toContainText('no such table: sales')
  await run(page, 'WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n) SELECT sum(i) FROM n')
  await button(page, 'Stop').click()
  await expect(page.getByLabel('Console output')).toContainText('SQL execution stopped.')
  await run(page, 'SELECT 7*9')
  await expect(page.getByRole('cell', { name: '63' })).toBeVisible()
})
