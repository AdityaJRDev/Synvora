// Optional Windows MySQL 8 fixture. Use a new data directory, random port and
// startup password. Never reuse system configuration or an existing service.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: pause } = require('node:timers/promises');
const assert = require('node:assert/strict');
const mysql = require('../backend/node_modules/mysql2/promise');
const { chromium, expect } = require('../frontend/node_modules/@playwright/test');
const { sqliteStore } = require('../backend/config/db');
const { createHub } = require('../backend/server');

async function verify() {
  const base = process.env.SYNVORA_MYSQL_HOME || 'C:/Program Files/MySQL/MySQL Server 8.0';
  const exe = path.join(base, 'bin', 'mysqld.exe');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'synvora-mysql-'));
  const pass = randomBytes(24).toString('hex');
  const login = randomBytes(24).toString('hex');
  const init = path.join(temp, 'bootstrap.sql');
  const args = ['--no-defaults', '--basedir=' + base, '--datadir=' + path.join(temp, 'data'),
    '--secure-file-priv=NULL', '--skip-log-bin', '--local-infile=OFF', '--mysqlx=0'];
  let server, admin, browser, hub;
  try {
    execFileSync(exe, [...args, '--initialize-insecure'], { windowsHide: true, timeout: 90000 });
    fs.writeFileSync(init, "ALTER USER 'root'@'localhost' IDENTIFIED BY '" + pass + "';\n", { mode: 0o600 });
    const reserve = net.createServer();
    reserve.listen(0, '127.0.0.1');
    await once(reserve, 'listening');
    const port = reserve.address().port;
    await new Promise(resolve => reserve.close(resolve));
    server = spawn(exe, [...args, '--no-monitor', '--bind-address=127.0.0.1', '--port=' + port, '--init-file=' + init],
      { windowsHide: true, stdio: 'ignore' });
    for (let n = 0; n < 100 && server.exitCode === null && !admin; n++) {
      await pause(250);
      try { admin = await mysql.createConnection({ host: '127.0.0.1', port, user: 'root', password: pass, serverPublicKey: fs.readFileSync(path.join(temp, 'data', 'public_key.pem')), connectTimeout: 2000 }); }
      catch (e) { if (e.code !== 'ECONNREFUSED') throw e; }
    }
    if (!admin) throw Error('Temporary MySQL startup failed.');
    const [[{ dir }]] = await admin.query('SELECT @@datadir AS dir');
    assert.equal(path.resolve(dir), path.resolve(temp, 'data'));
    fs.unlinkSync(init);
    await admin.query('CREATE DATABASE lab CHARACTER SET utf8mb4');
    await admin.query('CREATE TABLE lab.marks(id int PRIMARY KEY, student varchar(80))');
    await admin.query('CREATE TABLE lab.private_records(id int)');
    await admin.query('INSERT INTO lab.marks VALUES ?', [Array.from({ length: 81 }, (_, i) => [i, i === 2 ? null : "O'Brien · " + i])]);
    await admin.query("CREATE USER 'reader'@'localhost' IDENTIFIED BY '" + login + "'");
    await admin.query("GRANT SELECT ON lab.marks TO 'reader'@'localhost'");
    let page, peer;
    const env = { SYNVORA_MYSQL_PUBLIC_KEY: path.join(temp, 'data', 'public_key.pem'), SYNVORA_MYSQL_HOST: '127.0.0.1', SYNVORA_MYSQL_PORT: String(port) };
    if (process.argv[2]) {
      const { _electron } = require('../frontend/node_modules/playwright');
      browser = await _electron.launch({ executablePath: path.resolve(process.argv[2]),
        args: ['--user-data-dir=' + path.join(temp, 'profile'), '--team-loopback-only'], env: { ...process.env, ...env } });
      page = await browser.firstWindow();
      await page.getByText('Continue on this device').click();
      await page.getByLabel('Workspace name').fill('MySQL lab');
      await page.getByText('Create workspace').click();
    } else {
      hub = createHub({ db: sqliteStore(':memory:'), vaultKey:randomBytes(32).toString('base64'), teamLoopback: true });
      hub.server.listen(0, '127.0.0.1');
      await once(hub.server, 'listening');
      const origin = 'http://127.0.0.1:' + hub.server.address().port;
      browser = await chromium.launch({ channel: 'chrome' });
      page = await browser.newPage();
      const post = async (route, data, client = page) => {
        const response = await client.request.post(origin + '/api/' + route, { data, headers: { Origin: origin } });
        assert.ok(response.ok());
        return response.json();
      };
      await post('register', { email: 'my-check@example.org', password: login });
      const { _id } = await post('workspaces', { name: 'MySQL lab' });
      Object.assign(process.env, env, { SYNVORA_MYSQL_WORKSPACE: _id });
      peer = await browser.newPage();
      await post('register', { email: 'teammate@example.org', password: login }, peer);
      await post('workspaces/' + _id + '/members', { email: 'teammate@example.org' });
      await peer.goto(origin);
      await peer.getByText('MySQL lab', { exact: true }).click();
      await peer.getByRole('button', { name: 'Database', exact: true }).click();
      await expect(peer.getByRole('button', { name: 'MySQL', exact: true })).toHaveCount(0);
      await page.goto(origin);
      await page.getByText('MySQL lab', { exact: true }).click();
    }
    page.setDefaultTimeout(15000);
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Database').click();
    await button('MySQL').click();
    await page.getByLabel('Database name').fill('lab');
    await page.getByLabel('Username').fill('reader');
    await page.getByLabel('Password', { exact: true }).fill(login);
    await button('Connect').click();
    const tables = page.getByLabel('Source table');
    await expect(tables).toContainText('marks');
    await expect(tables).not.toContainText('private_records');
    await tables.selectOption({ label: 'lab.marks' });
    await expect(page.getByLabel('MySQL preview')).toContainText("O'Brien · 1");
    await expect(button('Add source row')).toHaveCount(0);
    await button('Direct SQL').click();
    const editor = page.getByLabel('External SQL', { exact: true });
    await editor.fill('SELECT student FROM marks WHERE id=?');
    await page.getByLabel('Query parameters').fill('[1]');
    await button('Run external SQL').click();
    await expect(page.getByLabel('External SQL results')).toContainText("O'Brien · 1");
    if (peer) {
      await expect(peer.getByLabel('External SQL results')).toHaveCount(0);
      await expect(peer.getByLabel('Database rows')).toHaveCount(0);
    }
    await editor.fill('DELETE FROM marks');
    await button('Run external SQL').click();
    await expect(page.getByText(/Use one read-only/)).toBeVisible();
    await button('Browse tables').click();
    await button('Next page').click();
    await expect(page.getByText('25 rows · Page 2')).toBeVisible();
    page.once('dialog', d => d.accept());
    await button('Copy full table').click();
    await expect(page.getByText('Copied 81 MySQL rows to mysql_sample.')).toBeVisible();
    await expect(page.getByLabel('Database rows')).toContainText('NULL');
    await button('Activity').click();
    await expect(page.getByLabel('Database audit log')).toContainText('MySQL browse');
    await expect(page.getByLabel('Database audit log')).toContainText('MySQL query');
    await expect(page.getByLabel('Database audit log')).not.toContainText('SELECT student');
    await button('Back to tables').click();
    await admin.query("GRANT INSERT, UPDATE, DELETE ON lab.marks TO 'reader'@'localhost'");
    async function open(save = false) {
      await page.getByLabel('Database name').fill('lab');
      await page.getByLabel('Username').fill('reader');
      await page.getByLabel('Password', { exact: true }).fill(login);
      if (save) await page.getByLabel('Save login on this host').check();
      await page.getByLabel('Allow MySQL writes').check();
      await button('Connect').click();
      await tables.selectOption({ label: 'lab.marks' });
      await expect(page.getByLabel('MySQL preview')).toContainText("O'Brien · 1");
    }
    await admin.query('CREATE TABLE lab.no_key(label varchar(50))');
    await admin.query("GRANT SELECT,INSERT ON lab.no_key TO 'reader'@'localhost'");
    await button('MySQL').click();
    await open();
    await tables.selectOption({ label: 'lab.no_key' });
    await expect(page.getByText(/Editing requires an InnoDB/)).toBeVisible();
    await expect(button('Add source row')).toHaveCount(0);
    await tables.selectOption({ label: 'lab.marks' });
    await button('Direct SQL').click();
    await editor.fill('UPDATE marks SET student=NULL');
    await button('Run external SQL').click();
    await expect(page.getByText(/Use one read-only/)).toBeVisible();
    await editor.fill('SELECT student FROM marks WHERE id < 0');
    await button('Run external SQL').click();
    await expect(page.getByText(/0 rows · .*ms/)).toBeVisible();
    await button('Browse tables').click();
    await button('Edit').first().click();
    await page.getByLabel('student', { exact: true }).fill('stale');
    await admin.query("UPDATE lab.marks SET student='new source' WHERE id=0");
    page.once('dialog', d => d.accept());
    await button('Save to MySQL').click();
    await expect(page.getByText(/row changed/)).toBeVisible();
    await open();
    await expect(page.getByLabel('MySQL preview')).toContainText('new source');
    await button('Edit').first().click();
    await page.getByLabel('student', { exact: true }).fill("Amy's book");
    page.once('dialog', d => d.accept());
    await button('Save to MySQL').click();
    await expect(page.getByLabel('MySQL preview')).toContainText("Amy's book");
    await button('Add source row').click();
    await page.getByLabel('id', { exact: true }).fill('-1');
    await page.getByLabel('student', { exact: true }).fill('remove me');
    page.once('dialog', d => d.accept());
    await button('Save to MySQL').click();
    await expect(page.getByLabel('MySQL preview')).toContainText('remove me');
    await button('Edit').first().click();
    page.once('dialog', d => d.accept());
    await button('Delete source row').click();
    await expect(page.getByText('MySQL delete completed.')).toBeVisible();
    await page.getByLabel('New project table').fill('mysql_live');
    await page.getByLabel('Check source').selectOption('5');
    page.once('dialog', d => d.accept());
    await button('Start live sync').click();
    const status = page.getByRole('region', { name: 'Live sync status' }).filter({ hasText: 'mysql_live' });
    await expect(status).toContainText('81 rows');
    await button('mysql_live').click();
    const grid = page.getByLabel('Database rows');
    await expect(grid).toContainText("Amy's book");
    if (peer) {
      await peer.getByRole('button', { name: 'mysql_live', exact: true }).click({ timeout: 10000 });
      await expect(peer.getByLabel('Database rows')).toContainText("Amy's book");
      await expect(peer.getByRole('button', { name: 'Stop sync' })).toHaveCount(0);
    }
    await admin.query("UPDATE lab.marks SET student='automatic refresh' WHERE id=0");
    await expect(grid).toContainText('automatic refresh', { timeout: 15000 });
    if (peer) {
      await expect(peer.getByLabel('Database rows')).toContainText('automatic refresh');
      console.log('Separate teammate received the sync with no connector controls or direct query results.');
    }
    await admin.query("CREATE TABLE lab.sync_people(id int PRIMARY KEY, score int, note varchar(50))");
    await admin.query("INSERT INTO lab.sync_people VALUES(1,80,'first'),(2,70,'second')");
    await admin.query("GRANT SELECT,INSERT,UPDATE,DELETE ON lab.sync_people TO 'reader'@'localhost'");
    await button('MySQL').click();
    await open(true);
    await tables.selectOption({ label: 'lab.sync_people' });
    await page.getByLabel('Keep syncing in the background').check();
    await page.getByLabel('Two-way sync').check();
    await page.getByLabel('New project table').fill('people_live');
    await page.getByLabel('Check source').selectOption('15');
    page.once('dialog', d => d.accept());
    await button('Start live sync').click();
    const people = page.getByRole('region', { name: 'Live sync status' }).filter({ hasText: 'people_live' });
    const control = name => people.getByRole('button', { name, exact: true });
    await expect(people).toContainText('2 rows');
    // The five-second mirror can hold the workspace database while inspecting
    // a new revision. Pause it during the local batch, then prove it catches
    // up independently while the other table is still awaiting approval.
    const mirror = name => status.getByRole('button', { name, exact:true });
    await mirror('Pause sync').click();
    await expect(status).toContainText('Paused.');
    await button('SQL workspace').click();
    const sql = page.getByLabel('SQL editor');
    // Check the actual SQL response, including any server alert. Never replay a
    // write just because a busy machine took longer to display the result.
    const response = page.locator('.dbWorkbench [role="status"], .dbWorkbench [role="alert"]');
    async function runProjectSql(query, expected) {
      await sql.fill(query);
      await sql.press('Control+Enter');
      await expect(response).toHaveText(expected, { timeout:15000 });
    }
    await runProjectSql("UPDATE people_live SET score='90' WHERE id='1'", /1 statement · 1 row changed/);
    await runProjectSql("DELETE FROM people_live WHERE id='2'; INSERT INTO people_live VALUES('3','75','third')",
      /2 statements · 2 rows changed/);
    await admin.query("UPDATE lab.sync_people SET note='remote' WHERE id=1");
    await button('Back to tables').click();
    await control('Sync now').click();
    await expect(people).toContainText('Owner review required');
    await mirror('Resume sync').click();
    await expect(status).toContainText('Live ·', { timeout:15000 });
    await expect(people).toContainText('Owner review required');
    await control('Review changes').click();
    const comparison = page.getByLabel('Compare sync values');
    await expect(comparison).toContainText('90');
    await expect(comparison).toContainText('remote');
    for (let i = 0; i < 2; i++) {
      await control('Next change').click();
      await expect(comparison).toBeVisible();
    }
    page.once('dialog', d => d.accept());
    await control('Apply reviewed changes').click();
    await expect(people).toContainText('Applied · 3 source changes');
    assert.deepEqual((await admin.query('SELECT * FROM lab.sync_people ORDER BY id'))[0],
      [{ id: 1, score: 90, note: 'remote' }, { id: 3, score: 75, note: 'third' }]);
    await button('people_live').click();
    await expect(page.getByLabel('Database rows')).toContainText('remote');
    await expect(people).toContainText('Background');
    await expect(status).toContainText('Live');
    console.log('MySQL two-way sync verified. Two simultaneous links, independent edits and approved insert/update/delete.');
    await status.getByRole('button', { name: 'Stop sync' }).click();
    await expect(status).toContainText('Stopped.');
    await button('Close database').click();
    await page.getByTitle('All workspaces').click();
    await expect(page.getByText('1 background link', {exact:true})).toBeVisible();
    await admin.query("UPDATE lab.sync_people SET note='background delivered' WHERE id=1");
    if (peer) {
      await peer.getByRole('button', {name:'people_live', exact:true}).click();
      await expect(peer.getByLabel('Database rows')).toContainText('background delivered', {timeout:35000});
      await expect(peer.getByRole('region',{name:'Live sync status'})).toHaveCount(0);
      console.log('Background save reached a teammate while the owner remained on the dashboard.');
    }
    await button('Sync Center').click();
    const center = page.getByRole('dialog', {name:'Sync Center'});
    await expect(center).toContainText('lab.sync_people');
    const schedule = center.getByLabel('Check every');
    await expect(center.getByLabel('Start at sign-in')).not.toBeChecked();
    await schedule.selectOption('300');
    await expect(schedule).toHaveValue('300');
    await center.getByRole('button',{name:'Pause',exact:true}).click();
    await expect(center.getByText('Paused',{exact:true})).toBeVisible();
    await center.getByLabel('Search saved links').fill('does-not-exist');
    await expect(center).toContainText('No matching links');
    await center.getByLabel('Search saved links').clear();
    if (peer) {
      const origin = new URL(page.url()).origin;
      const api = origin + '/api/sync-center';
      const summary = await (await page.request.get(api)).json();
      assert.equal(summary.links.length, 1);
      assert.ok(!JSON.stringify(summary).includes(login));
      assert.deepEqual((await (await peer.request.get(api)).json()).links, []);
      const { workspace, linkId } = summary.links[0];
      const outsider = await peer.request.post(api, {headers:{Origin:origin}, data:{ action:'resume',workspace,linkId }});
      assert.equal(outsider.status(),409);
      await page.setViewportSize({width:390,height:760});
      const width = await center.evaluate(el => [el.scrollWidth, el.clientWidth]);
      assert.ok(width[0] <= width[1]+1, 'Sync Center overflowed at mobile width');
      if (process.env.SYNVORA_CAPTURE_CENTER === '1') await page.screenshot({path:'release/v115-mobile.png'});
      await page.setViewportSize({width:1400,height:920});
    }
    await center.getByRole('button',{name:'Resume sync'}).click();
    await expect(center.getByText('Live',{exact:true})).toBeVisible({timeout:18000});
    await center.getByRole('button',{name:'Open database'}).click();
    console.log('Sync Center schedule, pause, search, resume and navigation passed.');
    await button('people_live').click();
    await expect(page.getByLabel('Database rows')).toContainText('background delivered', {timeout:35000});
    await control('Stop sync').click();
    await expect(people).toContainText('Stopped.');
    await button('Activity').click();
    await expect(page.getByLabel('Database audit log')).toContainText('MySQL update');
    console.log('MySQL passed. Restricted catalog, direct query, read-only checks, full import, stale edit, writes, automatic sync and stop verified.');
  } finally {
    try { await browser?.close(); await hub?.close(); }
    finally {
      if (admin) { await admin.query('SHUTDOWN').catch(() => {}); admin.destroy(); }
      if (server?.pid && server.exitCode === null) {
        const stopped = once(server, 'exit');
        const timer = setTimeout(() => server.kill(), admin ? 10000 : 500);
        await stopped;
        clearTimeout(timer);
      }
      if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('synvora-mysql-'))
        fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
