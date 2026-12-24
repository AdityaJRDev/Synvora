import { test, expect } from '@playwright/test'

test('an editor reconnects with a local change and merges a same-line peer change', async ({ page, browser }) => {
  await page.goto('/')
  await page.getByLabel('Email address').fill('coedit@example.org')
  await page.getByLabel('Password').fill('temporary-password')
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByText('Blank script', { exact: true }).click()
  await page.getByText('Co-edit', { exact: true }).click()
  await expect(page.getByText('Synced')).toBeVisible()
  const sharedEditor = page.getByLabel('Shared code editor for main.js')
  await sharedEditor.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Tab')
  await expect(sharedEditor).not.toBeFocused()
  const peer = await browser.newPage()
  await peer.context().addCookies(await page.context().cookies())
  let link
  await peer.routeWebSocket(/\/socket\.io\//, ws => {
    link = ws
    ws.connectToServer()
  })
  await peer.goto(page.url())
  await peer.getByText('Co-edit', { exact: true }).click()
  await expect(peer.getByText('Synced')).toBeVisible()
  await expect(page.locator('.peerCaret')).toHaveCount(1)
  await peer.context().setOffline(true)
  await link.close()
  await expect(peer.getByText(/Offline · edits kept/)).toBeVisible()
  await peer.locator('.cm-content').focus()
  await peer.keyboard.insertText('offline')
  await page.locator('.cm-content').focus()
  await page.keyboard.insertText('online')
  await expect(page.getByText('Synced')).toBeVisible()
  await expect(peer.locator('.cm-content')).toHaveText('offline')
  await peer.context().setOffline(false)
  for (const client of [page, peer]) {
    await expect(client.locator('.cm-content')).toHaveText('onlineoffline', { timeout: 15000 })
    await expect(client.getByText('Synced')).toBeVisible()
  }
  await peer.close()
  await page.reload()
  await expect(page.locator('.cm-content')).toHaveText('onlineoffline')
})
