import { defineConfig } from '@playwright/test'
import process from 'node:process'

const baseURL = 'http://127.0.0.1:5098'
export default defineConfig({
  testDir: './e2e',
  // These tests run real editors, browser previews and multiple paired sessions.
  workers: 1,
  timeout: 45000,
  use: {
    baseURL, channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'chrome' : undefined),
    // Match the packaged app. The editor must stay responsive while a cross-site preview stalls.
    launchOptions: { args: ['--site-per-process'] },
    viewport: { width: 1440, height: 900 },
  },
  globalSetup: './e2e/setup.js',
})
