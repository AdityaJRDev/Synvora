import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { Buffer } from 'node:buffer'
import { test, expect } from '@playwright/test'
import sheet from '../../scripts/field-sheet.cjs'

test('offline field sheet checks local bytes and exports only the selected trial', async ({ page }, info) => {
  const file = info.outputPath('trial.html')
  const installer = createHash('sha256').update('test').digest('hex')
  await writeFile(file, sheet.render({ tag: 'v2.0.0', sha: 'a'.repeat(40), installer }, 4))
  const requests = []
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()) })
  await page.context().setOffline(true)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(pathToFileURL(file).href)
  const select = text => page.getByLabel('Choose installer').setInputFiles({
    name: 'private-file.exe', mimeType: 'application/octet-stream', buffer: Buffer.from(text),
  })
  await select('too long')
  await expect(page.locator('#check')).toContainText('Size mismatch')
  await select('nope')
  await expect(page.locator('#check')).toContainText('Checksum mismatch')
  await select('test')
  await expect(page.locator('#check')).toContainText('SHA-256 matches')
  const step = page.getByRole('group', { name: 'Check the route' })
  await step.getByText('Pass').click()
  await step.getByText('Pass').click()
  await expect(page.locator('#count')).toHaveText('0/7')
  await step.getByText('Issue').click()
  await page.getByRole('button', { name: /Separate homes/ }).click()
  await expect(page.locator('#count')).toHaveText('0/7')
  await step.getByText('Blocked').click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save report' }).click()
  const report = await readFile(await (await download).path(), 'utf8')
  expect(report).toContain('Blocked - Check the route')
  expect(report).toContain('Pending 6')
  expect(report).not.toMatch(/private-file|Issue - Check the route|Campus Wi-Fi/)
  await page.getByRole('button', { name: /Campus Wi-Fi/ }).click()
  await expect(step.getByText('Issue')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(requests).toEqual([])
})
