// Exercise the production executable with a new, disposable user data directory.
const { _electron: electron } = require('../../frontend/node_modules/playwright');
const { expect } = require('../../frontend/node_modules/@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const executablePath = path.resolve(process.argv[2] || 'release/win-unpacked/Synvora.exe');
const previous = process.argv[3];
const previousVersion = process.argv[4];
const hasHome = !previous || previousVersion === '2.0.0-beta.1';
const hasDatabase = hasHome || /^1\.(?:[89]|1[0-8])\./.test(previousVersion);
const base = path.resolve(__dirname, '../.test-data');
fs.mkdirSync(base, { recursive: true });
const profile = fs.mkdtempSync(path.join(base, 'profile-'));
const args = ['--user-data-dir=' + profile, '--team-loopback-only'];
const backup = path.join(profile, 'test.sqlite');
const errors = [];
let app;
let page;

async function launch(binary = executablePath) {
  const start = Date.now();
  app = await electron.launch({ executablePath: binary, args, timeout: 30000 });
  app.process().stderr.on('data', data => {
    if (/exception|failed to load|uncaught/i.test(data)) console.error(data.toString().slice(0, 1000));
  });
  page = await app.firstWindow({ timeout: 20000 });
  page.setDefaultTimeout(10000);
  page.on('pageerror', err => errors.push(err.message));
  await page.getByText('Continue on this device').waitFor();
  await expect(page).toHaveTitle('Synvora · Collaborative workspace');
  await expect(page.locator('.feature h1')).toHaveText('A new space to build together.');
  await expect(page.getByText('Welcome to Synvora')).toBeVisible();
  const info = await page.evaluate(() => window.synvoraDesktop.info());
  console.log('Ready in', Date.now() - start, 'ms', info.version, info.current);
  assert.equal(info.root, path.join(profile, 'Libraries'));
  assert.equal(info.version, binary === previous ? previousVersion : require('../../package.json').version);
  if (binary !== previous || previousVersion !== '0.9.0-beta.1') {
    assert.ok(info.checkedFiles > 0, 'Packaged startup verified the installation');
  }
  assert.equal((await fetch(new URL('/api/health', page.url()))).status, 403);
  await page.screenshot({ path: path.join(profile, info.current === 'Synvora.sqlite' ? 'desktop.png' : 'restored.png') });
  await page.getByText('Continue on this device').click();
}

async function checkRecovery() {
  await app.close();
  app = null;
  await launch();
  await page.getByText('Desktop test', { exact: true }).click();
  const editor = () => page.locator('.cm-content');
  await expect(editor()).toHaveText('console.log(7 * 8)');
  await expect(page.getByText('Saved chat')).toBeVisible();
  await page.getByText('History', { exact: true }).click();
  await expect(page.getByText('Desktop checkpoint', { exact: true })).toBeVisible();
  await page.getByTitle('Close history').click();
  const unsaved = 'console.log("unsaved before crash")';
  await editor().focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText(unsaved);
  // Interrupt only this disposable renderer after the separate draft store acknowledges the edit.
  await expect.poll(() => {
    const db = new DatabaseSync(path.join(profile, 'Drafts.sqlite'), { readOnly: true });
    try { return db.prepare('SELECT body FROM recovery').all().some(row => JSON.parse(row.body).code === unsaved); }
    finally { db.close(); }
  }).toBe(true);
  const crashed = page.waitForEvent('crash', { timeout: 10000 });
  await app.evaluate(({ BrowserWindow }) => {
    const windows = BrowserWindow.getAllWindows();
    if (windows.length !== 1) throw Error('Expected a single disposable test window');
    windows[0].webContents.forcefullyCrashRenderer();
  });
  await crashed;
  await app.close();
  app = null;
  await launch();
  await page.getByText('Drafts · 1', { exact: true }).click();
  const copy = path.join(profile, 'recovered.txt');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath });
  }, copy);
  const saveCopy = page.getByRole('button', { name: 'Save text copy', exact: true });
  await saveCopy.click();
  await expect(page.getByText('Text copy saved.')).toBeVisible();
  assert.equal(fs.readFileSync(copy, 'utf8'), unsaved);
  await saveCopy.click();
  await expect(page.getByText('That file exists. Choose a new name.')).toBeVisible();
  await page.getByText('Recover as new workspace', { exact: true }).click();
  await expect(editor()).toHaveText(unsaved);
  await page.getByTitle('All workspaces').click();
  await page.getByText('Desktop test', { exact: true }).click();
  await expect(editor()).toHaveText('console.log(7 * 8)');
  await page.getByTitle('All workspaces').click();
  console.log('Recovered a persisted draft after a renderer crash and verified the original workspace.');
}

async function run() {
  await launch(previous);
  await promisify(execFile)(previous || executablePath, args, { timeout: 10000, windowsHide: true });
  assert.equal(app.windows().length, 1);
  await expect(page.getByRole('button', { name: 'Start walkthrough' })).toBeVisible();
  const zoom = factor => app.evaluate(({ BrowserWindow }, value) => {
    BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(value);
  }, factor);
  const normalWidth = await page.evaluate(() => innerWidth);
  await zoom(2);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThanOrEqual(Math.ceil(normalWidth / 2));
  await page.keyboard.press('F1');
  await expect(page.getByLabel('Search help')).toBeFocused();
  await expect(page.getByLabel('Search help')).toBeInViewport();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('Help and settings');
  if (!previous) {
    await expect(page.getByRole('dialog')).toContainText('Synvora ' + require('../../package.json').version + ' · Desktop');
  }
  await expect(page.getByRole('dialog').evaluate(el => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Search help')).toBeHidden();
  await zoom(1);
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(normalWidth);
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
  await page.getByRole('button', { name: 'Share', exact: true }).click();
    if (process.env.TEST_SYNVORA_DESKTOP_RELAY === '1') {
      await page.getByRole('button', { name: 'Internet', exact: true }).click();
      await expect(page.getByText('Synvora Community', { exact: true })).toBeVisible();
    }
  await page.getByText('Start sharing').click();
  await page.getByText('Create invite').click();
  const invitation = await page.getByLabel(/One-time viewer invite/).inputValue();
  await other.getByText('Join team').click();
  await other.getByLabel('Display name').fill('Desktop guest');
  await other.getByLabel('Invite code').fill(invitation);
  await other.getByText('Request access').click();
  await page.getByText('Approve', { exact: true }).click();
  await expect(other.getByText('Viewer · read only')).toBeVisible();
  await expect(other.getByText('Co-edit', { exact: true })).toHaveCount(0);
  await expect(other.getByText('Run', { exact: true })).toHaveCount(0);
  await expect(other.locator('.cm-content')).toContainText('7 * 8');
  await page.getByText('Stop sharing').click();
  await expect(other.locator('header')).toContainText('Session ended');
  await other.getByTitle('All workspaces').click();
  await other.getByText('Desktop test').click({ timeout: 10000 });
  await expect(other.getByText('Saved chat')).toBeVisible();
  await other.getByLabel('Console command').fill('3 * 9');
  await other.getByLabel('Console command').press('Enter');
  await expect(page.getByText('27', { exact: true })).toBeVisible();
  for (const client of [page, other]) {
    await client.getByText('Co-edit', { exact: true }).click();
    await expect(client.getByText('Synced', { exact: true })).toBeVisible();
    await client.locator('.cm-content').focus();
    await client.keyboard.press('Control+End');
  }
  await other.keyboard.insertText(' // shared');
  await expect(page.locator('.cm-content')).toContainText('// shared');
  await other.getByTitle('Undo my edit').click();
  await expect(page.locator('.cm-content')).toHaveText('console.log(7 * 8)');
  for (const client of [other, page]) await client.getByText('Leave co-edit', { exact: true }).click();
  await other.close();
  await page.getByTitle('New file', { exact: true }).click();
  await page.getByLabel('Project path').fill('index.html');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('<h1>Project test</h1>');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByText('History', { exact: true }).click();
  await page.getByLabel('Checkpoint name').fill('Desktop checkpoint');
  await page.getByText('Save checkpoint', { exact: true }).click();
  await expect(page.getByText('Checkpoint saved.')).toBeVisible();
  await page.getByTitle('Close history').click();
  if (hasDatabase) {
    await page.getByRole('button', { name: 'Database', exact: true }).click();
    await page.getByRole('button', { name: 'Import CSV' }).click();
    await page.getByLabel('Choose CSV file').setInputFiles({
      name: 'legacy.csv', mimeType: 'text/csv', buffer: Buffer.from('place,score\nSalem,93'),
    });
    await page.getByRole('button', { name: 'Create table' }).click();
    await expect(page.getByLabel('Database rows')).toContainText('Salem');
    await page.getByRole('button', { name: 'Close database' }).click();
  }
  for (const [format, label] of [['synvora.json', 'Synvora copy (.synvora.json)'], ['zip', 'Source files (.zip)']]) {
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
  if (hasHome) {
    await page.getByRole('button', {name: 'Pin Desktop test', exact:true}).click();
    await expect(page.getByRole('button', {name: 'Unpin Desktop test', exact:true})).toBeVisible();
  }
  // Only the OS file pickers and confirmation are stubbed. Exercise actual IPC and SQLite.
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ filePath: target });
  }, backup);
  await page.getByText('Libraries', { exact: true }).click();
  await page.getByText('Save backup').click();
  await expect(page.getByRole('status')).toContainText('Backup saved');
  await checkRecovery();
  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ filePaths: [target] });
  }, backup);
  await page.getByText('Libraries', { exact: true }).click();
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
  assert.match((await page.evaluate(() => window.synvoraDesktop.info())).current, /^Imported /);
  await expect(page.getByLabel('Workspace name')).toBeVisible();
  await expect(page.getByText('Drafts · 1', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Recovered · main.js', { exact: true })).toHaveCount(0);
  await page.getByLabel('Import source file').setInputFiles(script);
  await expect(page.locator('.cm-content')).toHaveText('console.log(7 * 8)');
  await expect(page.getByLabel('Console output')).not.toContainText('56');
  await page.getByTitle('All workspaces').click();
  if (!hasHome) await page.getByRole('button',{name:'Pin Desktop test',exact:true}).click();
  await expect(page.getByRole('button',{name:'Unpin Desktop test',exact:true})).toBeVisible();
  await page.getByText('Desktop test').click();
  await expect(page.locator('.cm-content')).toHaveText('console.log(7 * 8)');
  await expect(page.getByText('Saved chat')).toBeVisible();
  await page.getByRole('button',{name:'Quick open',exact:true}).click();
  const search = page.getByRole('combobox',{name:'Search commands, files and code'});
  await search.fill('version history');
  await search.press('Enter');
  await expect(page.getByText('Desktop checkpoint', { exact: true })).toBeVisible();
  await page.getByTitle('Close history').click();
  await page.getByRole('button',{name:'Git',exact:true}).click();
  const source = page.getByRole('dialog',{name:'Source control'});
  await source.getByRole('button',{name:'Initialize Git'}).click();
  await source.getByLabel('Include main.js').check({timeout:20000});
  await source.getByLabel('Commit message').fill('Save recovered script');
  await source.getByRole('button',{name:'Commit selected'}).click();
  await expect(source).toContainText('Committed ',{timeout:25000});
  await source.getByRole('button',{name:'Commits',exact:true}).click();
  await expect(source).toContainText('Save recovered script');
  await source.getByRole('button',{name:'Ignore',exact:true}).click();
  await source.getByLabel('Patterns for this workspace').fill('local-only.txt');
  await source.getByRole('button',{name:'Save ignore rules'}).click();
  await expect(source).toContainText('Updated local Git ignore rules.',{timeout:20000});
  await source.getByRole('button',{name:'Pull requests',exact:true}).click();
  await expect(source).toContainText('Connect a repository');
  await source.getByRole('button',{name:'Team',exact:true}).click();
  await expect(source.getByRole('button',{name:'Start branch board'})).toBeEnabled();
  await source.getByRole('button',{name:'Close Git'}).click();
  console.log('Packaged source control initialized a repository and verified a local commit.');
  if (hasDatabase) {
    await page.getByRole('button', { name: 'Database', exact: true }).click();
    await expect(page.getByLabel('Database rows')).toContainText('Salem');
    await page.getByRole('button', { name: 'Close database' }).click();
    const current = (await page.evaluate(() => window.synvoraDesktop.info())).current;
    const db = new DatabaseSync(path.join(profile, 'Libraries', current), { readOnly: true });
    try {
      const saved = JSON.parse(db.prepare("SELECT project FROM workspaces WHERE name='Desktop test'").get().project);
      assert.ok(saved.databaseRef?.bytes && !saved.database);
    } finally { db.close(); }
    console.log('Verified the restored project database and disk-backed version.');
  }
  await page.getByLabel('Open index.html', { exact: true }).click();
  await expect(page.locator('.cm-content')).toHaveText('<h1>Project test</h1>');
  await page.getByTitle('All workspaces').click();
  await page.getByLabel('Import Synvora project').setInputFiles(path.join(profile, 'export.synvora.json'));
  await page.getByLabel('Open index.html', { exact: true }).click();
  await expect(page.locator('.cm-content')).toHaveText('<h1>Project test</h1>');
  await expect(page.getByText('Saved chat')).toHaveCount(0);
  await page.getByTitle('All workspaces').click();
  await page.getByRole('button', { name: 'Campus events' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = page.frameLocator('iframe[title="Website preview"]');
  await expect(preview.locator('article')).toHaveCount(3, { timeout: 12000 });
  await preview.getByRole('combobox').selectOption('Tech');
  await expect(preview.locator('article')).toHaveCount(2);
    await page.getByRole('button', { name: 'Present', exact: true }).click();
    await page.getByRole('button', { name: 'Present saved site' }).click();
    await expect(preview.locator('article')).toHaveCount(3, { timeout: 12000 });
    await page.getByRole('button', { name: 'Stop presenting' }).click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await page.getByLabel('Open main.js', { exact: true }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('document.querySelector("h1").textContent = [typeof synvoraDesktop, typeof require, typeof process].join(",")');
  await expect(preview.locator('h1')).toHaveText('undefined,undefined,undefined');
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('const until = Date.now() + 12500; while (Date.now() < until) {}');
  await expect(page.getByText(/Preview stopped responding/)).toBeVisible({ timeout: 10500 });
  await page.getByTitle('Close preview').click();
  await expect(page.locator('.cm-content')).toContainText('until');
  page.once('dialog', dialog => dialog.accept());
  await page.getByTitle('All workspaces').click();
  await expect(page.getByLabel('Workspace name')).toBeVisible();
  await expect(page.getByText('Drafts · 1', { exact: true })).toBeVisible();
  await app.close();
  app = null;
  await launch();
  await page.getByText('Drafts · 1', { exact: true }).click();
  await expect(page.locator('dialog pre')).toContainText('const until');
  await page.getByTitle('Close drafts').click();
  assert.deepEqual(errors, []);
  await page.getByRole('button', { name: 'Start by language' }).click();
  await page.getByRole('button', { name: 'Create TypeScript project' }).click();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByLabel('Console output')).toContainText('Average temperature 30');
  assert.deepEqual(errors, []);
  await page.getByTitle('All workspaces').click();
  await page.getByRole('button', { name: 'Start by language' }).click();
  await page.getByLabel('Search languages').fill('Python');
  await page.getByRole('button', { name: 'Create Python project' }).click();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByLabel('Console output')).toContainText('Weekly total 15', { timeout: 12000 });
  await page.getByRole('button', { name: 'Review files (1)' }).click();
  await expect(page.getByLabel('Generated file contents')).toContainText('"total": 15');
  await page.getByRole('button', { name: 'Add to project' }).click();
  await expect(page.getByText('Added report.json to the project.')).toBeVisible();
  await page.getByRole('button', { name: 'Close results' }).click();
  await page.getByRole('button', { name: 'Packages', exact: true }).click();
  await page.getByRole('button', { name: 'Install more-itertools' }).click();
  await expect(page.getByText('Installed more-itertools from the offline cache.')).toBeVisible();
  await page.getByRole('button', { name: 'Close packages' }).click();
  await page.getByLabel('Code editor for main.py').focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('from more_itertools import chunked\nprint(list(chunked(range(4), 2)))');
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByLabel('Console output')).toContainText('[[0, 1], [2, 3]]');
  await page.getByTitle('All workspaces').click();
  await page.getByRole('button', { name: 'Start by language' }).click();
  await page.getByLabel('Search languages').fill('SQL');
  await page.getByRole('button', { name: 'Create SQL project' }).click();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByRole('cell', { name: 'Notebook' })).toBeVisible();
  await page.getByRole('button', { name: 'Explore & export' }).click();
  const csv = path.join(profile, 'results.csv');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath });
  }, csv);
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await expect.poll(() => fs.existsSync(csv) && fs.readFileSync(csv, 'utf8')).toContain('"Notebook","2","80"');
  await page.getByRole('button', { name: 'Close SQL results' }).click();
  await page.getByRole('button', { name: 'Database', exact: true }).click();
  await page.getByRole('button', { name: 'Import CSV' }).click();
  await page.getByLabel('Choose CSV file').setInputFiles(csv);
  await page.getByRole('button', { name: 'Create table' }).click();
  await expect(page.getByLabel('Database rows')).toContainText('Notebook');
  await page.getByRole('button', { name: 'Access', exact: true }).click();
  await page.getByRole('button', { name: 'Only me' }).click();
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(page.getByText('Only you', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'PostgreSQL' }).click();
  await expect(page.getByLabel('Database name')).toBeVisible();
  await page.getByRole('button', { name: 'Back to tables' }).click();
  await page.getByRole('button', { name: 'New Python report' }).click();
  await expect(page.getByLabel('Project database', { exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'Run', exact: true }).click();
  await expect(page.getByLabel('Console output')).toContainText("'revenue': 80", { timeout: 12000 });
  assert.deepEqual(errors, []);
  console.log('Desktop test passed:', profile);
}

run().catch(async error => {
  console.error(error, errors);
  process.exitCode = 1;
}).finally(async () => { if (app) await app.close(); });
