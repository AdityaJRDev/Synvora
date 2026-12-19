// Exercise the production executable with a new, disposable user data directory.
const { _electron: electron } = require('../../frontend/node_modules/playwright');
const { expect } = require('../../frontend/node_modules/@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const assert = require('node:assert/strict');

const executablePath = path.resolve(process.argv[2] || 'release/win-unpacked/Nexus.exe');
const base = path.resolve(__dirname, '../.test-data');
fs.mkdirSync(base, { recursive: true });
const profile = fs.mkdtempSync(path.join(base, 'profile-'));
const args = ['--user-data-dir=' + profile];
const backup = path.join(profile, 'test.sqlite');
const errors = [];
let app;
let page;

async function launch() {
  const start = Date.now();
  app = await electron.launch({ executablePath, args, timeout: 30000 });
  app.process().stderr.on('data', data => {
    if (/exception|failed to load|uncaught/i.test(data)) console.error(data.toString().slice(0, 1000));
  });
  page = await app.firstWindow({ timeout: 20000 });
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => errors.push(err.message));
  await page.getByText('Continue on this device').waitFor();
  const info = await page.evaluate(() => window.nexusDesktop.info());
  console.log('Ready in', Date.now() - start, 'ms', info.version, info.current);
  assert.equal(info.root, path.join(profile, 'Libraries'));
  assert.equal(info.version, require('../../package.json').version);
  assert.equal((await fetch(new URL('/api/health', page.url()))).status, 403);
  await page.screenshot({ path: path.join(profile, info.current === 'Nexus.sqlite' ? 'desktop.png' : 'restored.png') });
  await page.getByText('Continue on this device').click();
}

async function run() {
  await launch();
  await promisify(execFile)(executablePath, args, { timeout: 10000, windowsHide: true });
  assert.equal(app.windows().length, 1);
  await page.screenshot({ path: path.join(profile, 'dashboard.png') });
  await page.getByLabel('Workspace name').fill('Desktop test');
  await page.getByText('Create workspace').click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('console.log(7 * 8)');
  await page.getByText('Run', { exact: true }).click();
  await expect(page.getByText('56', { exact: true })).toBeVisible();
  const script = path.join(profile, 'export.js');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath });
  }, script);
  await page.getByRole('button', { name: 'Export JavaScript' }).click();
  await expect.poll(() => fs.existsSync(script) && fs.readFileSync(script, 'utf8')).toBe('console.log(7 * 8)');
  await page.getByLabel('Team message', { exact: true }).fill('Saved chat');
  await page.getByLabel('Team message', { exact: true }).press('Enter');
  await expect(page.getByText('Saved chat')).toBeVisible();
  const second = app.waitForEvent('window', { timeout: 15000 });
  await page.getByText('New window').click();
  const other = await second;
  await other.getByText('Continue on this device').click({ timeout: 10000 });
  await other.getByText('Desktop test').click({ timeout: 10000 });
  await expect(other.getByText('Saved chat')).toBeVisible();
  await other.getByLabel('Console command').fill('3 * 9');
  await other.getByLabel('Console command').press('Enter');
  await expect(page.getByText('27', { exact: true })).toBeVisible();
  await other.close();
  await page.getByTitle('New file', { exact: true }).click();
  await page.getByLabel('Project path').fill('index.html');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('<h1>Project test</h1>');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  for (const [format, label] of [['nexus.json', 'Nexus copy (.nexus.json)'], ['zip', 'Source files (.zip)']]) {
    const target = path.join(profile, 'export.' + format);
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ filePath });
    }, target);
    await page.getByTitle('Export project').click();
    await page.getByText(label, { exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    assert.ok(fs.statSync(target).size > 0);
  }
  await page.getByTitle('All workspaces').click();
  // Only the OS file pickers and confirmation are stubbed. Exercise actual IPC and SQLite.
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ filePath: target });
    dialog.showOpenDialog = async () => ({ filePaths: [target] });
  }, backup);
  await page.getByText('Libraries', { exact: true }).click();
  await page.getByText('Save backup').click();
  await expect(page.getByRole('status')).toContainText('Backup saved');
  await page.getByText('Import a copy').click();
  await expect(page.getByRole('status')).toContainText('Imported');
  await page.screenshot({ path: path.join(profile, 'libraries.png') });
  await app.evaluate(({ app, dialog }) => {
    dialog.showMessageBox = async () => ({ response: 1 });
    // Let the test harness re-launch using the same test profile.
    app.relaunch = () => {};
  });
  const exit = app.waitForEvent('close', { timeout: 15000 });
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await exit;
  app = null;
  await launch();
  assert.match((await page.evaluate(() => window.nexusDesktop.info())).current, /^Imported /);
  await page.getByLabel('Import JavaScript file').setInputFiles(script);
  await expect(page.locator('.cm-content')).toHaveText('console.log(7 * 8)');
  await expect(page.getByLabel('Console output')).not.toContainText('56');
  await page.getByTitle('All workspaces').click();
  await page.getByText('Desktop test').click();
  await expect(page.locator('.cm-content')).toHaveText('console.log(7 * 8)');
  await expect(page.getByText('Saved chat')).toBeVisible();
  await page.getByLabel('Open index.html', { exact: true }).click();
  await expect(page.locator('.cm-content')).toHaveText('<h1>Project test</h1>');
  await page.getByTitle('All workspaces').click();
  await page.getByLabel('Import Nexus project').setInputFiles(path.join(profile, 'export.nexus.json'));
  await page.getByLabel('Open index.html', { exact: true }).click();
  await expect(page.locator('.cm-content')).toHaveText('<h1>Project test</h1>');
  await expect(page.getByText('Saved chat')).toHaveCount(0);
  assert.deepEqual(errors, []);
  console.log('Desktop test passed:', profile);
}

run().catch(async error => {
  console.error(error, errors);
  console.error(await page?.locator('body').innerText({ timeout: 1000 }).catch(() => 'Window unavailable'));
  process.exitCode = 1;
}).finally(async () => { if (app) await app.close(); });
