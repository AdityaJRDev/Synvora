// Optional online smoke test. Only reads a public example, never signs in or pushes.
const { once } = require('node:events');
const path = require('node:path');
const fs = require('node:fs');
const { chromium, _electron:electron, expect } = require('../frontend/node_modules/@playwright/test');
const { createHub } = require('../backend/server');
const { sqliteStore } = require('../backend/config/db');

async function run(binary) {
  const base = path.resolve(__dirname,'../desktop/.test-data');
  const output = path.resolve(__dirname,'../release', 'v' + require('../package.json').version);
  fs.mkdirSync(output, { recursive:true });
  fs.mkdirSync(base,{recursive:true});
  const profile = fs.mkdtempSync(path.join(base,'git-public-'));
  let app, page, hub;
  try {
    if (binary) {
      app = await electron.launch({ executablePath:path.resolve(binary),args:['--user-data-dir=' + profile,'--team-loopback-only'] });
      page = await app.firstWindow();
      await page.getByText('Continue on this device').click();
    } else {
      hub = createHub({db:sqliteStore(':memory:')});
      hub.server.listen(0,'127.0.0.1');
      await once(hub.server,'listening');
      app = await chromium.launch({channel:process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'chrome' : undefined)});
      page = await app.newPage();
      await page.goto('http://127.0.0.1:' + hub.server.address().port);
      await page.getByLabel('Email address').fill('clone@example.org');
      await page.getByLabel('Password').fill('temporary-password');
      await page.getByRole('button',{name:'Create account'}).click();
    }
    const button = name => page.getByRole('button',{name,exact:true});
    await button('Clone from GitHub').click();
    await page.getByLabel('GitHub repository').fill('https://github.com/octocat/Spoon-Knife.git');
    if (binary) await expect(page.getByLabel(/Use Git Credential Manager/)).not.toBeChecked();
    await button('Clone repository').click();
    const git = page.getByRole('dialog',{name:'Source control'});
    await expect(git.getByText('All saved files committed')).toBeVisible({timeout:120000});
    await button('Commits').click();
    await expect(git.locator('.gitBranch').first()).toBeVisible();
    await button('GitHub').click();
    await expect(git).toContainText('github.com/octocat/Spoon-Knife');
    if (binary) await expect(button('Push branch')).toBeDisabled();
    else await expect(button('Push branch')).toHaveCount(0);
    await button('Fetch').click();
    await expect(git).toContainText('Fetched GitHub branches.', {timeout:120000});
    await expect(button('Branches')).toBeEnabled({timeout:25000});
    await button('Branches').click();
    await expect(git).toContainText('Current');
    await page.screenshot({path:path.join(output,'github' + (binary ? '-desktop' : '') + '.png')});
    const branch = git.locator('.gitBranch').filter({ hasText:'change-the-title' }).first();
    await branch.getByRole('button',{name:'Compare'}).click();
    await expect(git.getByText(/Branch differences ·/)).toBeVisible({timeout:20000});
    await expect(git).toContainText('origin/change-the-title');
    await expect(button('Back')).toBeEnabled({timeout:20000});
    const leaveComparison = dialog=>dialog.accept();
    page.on('dialog',leaveComparison);
    try { await button('Back').click(); }
    finally { page.off('dialog',leaveComparison); }
    await button('Pull requests').click();
    await button('Load pull requests').click();
    await expect(button('Open by number')).toBeVisible({timeout:30000});
    await git.locator('.prRow').first().click();
    await expect(git.getByText(/Changed files ·/)).toBeVisible({timeout:65000});
    await expect(button('Submit review')).toHaveCount(0);
    await page.screenshot({path:path.join(output,'pulls' + (binary ? '-desktop' : '') + '.png')});
    // The board lives only in this disposable workspace. All GitHub access stays anonymous.
    if (await button('Share patch with team').count()) {
      page.once('dialog',dialog=>dialog.accept());
      await button('Share patch with team').click();
      await expect(git.getByText('Team feedback · 0')).toBeVisible({timeout:65000});
      await button('Team').click();
      await expect(git.getByText(/Pull request #/)).toBeVisible();
      await expect(git.getByLabel('Line differences')).toBeVisible();
      console.log('Verified a live public GitHub patch on a private test board.');
    }
    await button('Close Git').click();
    await expect(page.getByLabel('Open index.html',{exact:true})).toBeVisible();
    console.log('GitHub public clone, commit history, anonymous fetch, remote branch comparison, public pull review and push restrictions passed.');
  } finally {
    await app?.close();
    await hub?.close();
    if (path.dirname(profile) === base && path.basename(profile).startsWith('git-public-'))
      fs.rmSync(profile,{recursive:true,force:true,maxRetries:5});
  }
}
run(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
