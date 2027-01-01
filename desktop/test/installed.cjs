// Called only by installer.ps1 in a fresh hosted runner. Keep test projects away from the build.
const { _electron: electron } = require('../../frontend/node_modules/playwright');
const { expect } = require('../../frontend/node_modules/@playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { version } = require('../../package.json');

async function verifyInstalled() {
  assert.equal(process.env.GITHUB_ACTIONS, 'true');
  assert.equal(process.env.SYNVORA_RUNNER_TYPE, 'github-hosted');
  const [, , executablePath, mode, fromVersion] = process.argv;
  assert.ok(Object.hasOwn(require('./baselines.json'), fromVersion));
  const hasPins = fromVersion.startsWith('2.');
  assert.ok(['seed', 'upgrade', 'reinstall'].includes(mode));
  const profile = path.join(process.env.RUNNER_TEMP, 'Synvora upgrade profile ' + fromVersion);
  const backup = path.join(profile, 'pre-upgrade.sqlite');
  const launch = () => electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--team-loopback-only'] });
  let app = await launch();
  try {
    const page = await app.firstWindow({ timeout: 30000 });
    page.setDefaultTimeout(15000);
    await page.getByText('Continue on this device').waitFor();
    const info = await page.evaluate(() => window.synvoraDesktop.info());
    assert.equal(info.version, mode === 'seed' ? fromVersion : version);
    assert.equal(info.root, path.join(profile, 'Libraries'));
    await page.getByText('Continue on this device').click();
    const checkPin = async window => {
      if (hasPins) {
        await expect(window.getByRole('button', {name:'Unpin Upgrade project', exact:true})).toBeVisible();
      }
    };
    if (mode === 'seed') {
      await page.getByLabel('Workspace name').fill('Upgrade project');
      await page.getByText('Create workspace').click();
      await page.locator('.cm-content').focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText('console.log("retained")');
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible();
      const message = page.getByLabel('Team message', { exact: true });
      await message.fill('Before upgrade');
      await message.press('Enter');
    } else {
      assert.ok(info.checkedFiles > 0);
      await checkPin(page);
      await page.getByText('Upgrade project', { exact: true }).click();
    }
    async function checkProject(window, seed = false) {
      await expect(window.locator('.cm-content')).toHaveText('console.log("retained")');
      await expect(window.getByText('Before upgrade', { exact: true })).toBeVisible();
      await window.getByText('History', { exact: true }).click();
      if (seed) {
        await window.getByLabel('Checkpoint name').fill('Before setup');
        await window.getByText('Save checkpoint', { exact: true }).click();
        await expect(window.getByText('Checkpoint saved.')).toBeVisible();
      }
      await expect(window.getByText('Before setup', { exact: true })).toBeVisible();
      await window.getByTitle('Close history').click();
    }
    await checkProject(page, mode === 'seed');
    console.log('Verified installed version', info.version, 'with project, checkpoint and chat.');
    if (mode === 'upgrade') return;
    await page.getByTitle('All workspaces').click();
    if (mode === 'seed' && hasPins) {
      await page.getByRole('button', { name:'Pin Upgrade project', exact:true }).click();
      await checkPin(page);
    }
    await page.getByText('Libraries', { exact: true }).click();
    if (mode === 'seed') {
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ filePath });
      }, backup);
      await page.getByText('Save backup').click();
      await expect(page.getByRole('status')).toContainText('Backup saved');
      return;
    }
    await app.evaluate(({ app, dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ filePaths: [filePath] });
      dialog.showMessageBox = async () => ({ response: 1 });
      app.relaunch = () => {};
    }, backup);
    await page.getByText('Import a copy').click();
    await expect(page.getByRole('status')).toContainText('Imported');
    const closed = app.waitForEvent('close', { timeout: 15000 });
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await closed;
    app = await launch();
    const restored = await app.firstWindow({ timeout: 30000 });
    await restored.getByText('Continue on this device').click();
    const imported = await restored.evaluate(() => window.synvoraDesktop.info());
    assert.equal(imported.version, version);
    assert.equal(imported.root, info.root);
    assert.match(imported.current, /^Imported /);
    await checkPin(restored);
    await restored.getByText('Upgrade project', { exact: true }).click();
    await checkProject(restored);
    console.log('Restored the pre-upgrade backup into a separate library after reinstall.');
  } finally { await app.close(); }
}

verifyInstalled().catch(error => { console.error(error); process.exitCode = 1; });
