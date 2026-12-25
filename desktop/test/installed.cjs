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
  assert.ok(['seed', 'verify'].includes(mode));
  const profile = path.join(process.env.RUNNER_TEMP, 'Synvora upgrade profile ' + fromVersion);
  const app = await electron.launch({ executablePath, args: ['--user-data-dir=' + profile, '--team-loopback-only'] });
  try {
    const page = await app.firstWindow({ timeout: 30000 });
    page.setDefaultTimeout(15000);
    await page.getByText('Continue on this device').waitFor();
    const info = await page.evaluate(() => window.synvoraDesktop.info());
    assert.equal(info.version, mode === 'seed' ? fromVersion : version);
    assert.equal(info.root, path.join(profile, 'Libraries'));
    await page.getByText('Continue on this device').click();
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
      await page.getByText('Upgrade project', { exact: true }).click();
    }
    await expect(page.locator('.cm-content')).toHaveText('console.log("retained")');
    await expect(page.getByText('Before upgrade', { exact: true })).toBeVisible();
    console.log('Verified installed version', info.version, 'with project and chat.');
  } finally { await app.close(); }
}

verifyInstalled().catch(error => { console.error(error); process.exitCode = 1; });
