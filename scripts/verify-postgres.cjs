// Optional local verification. Creates a new cluster on a random loopback
// port, using isolated credentials. Never connects to an existing cluster.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const { Client } = require('../backend/node_modules/pg');
const { chromium, expect } = require('../frontend/node_modules/@playwright/test');
const { sqliteStore } = require('../backend/config/db');
const { createHub } = require('../backend/server');

async function verify() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'synvora-pg-'));
  const data = path.join(temp, 'cluster');
  const password = randomBytes(24).toString('hex');
  const login = randomBytes(24).toString('hex');
  const secret = path.join(temp, 'init');
  const win = process.platform === 'win32';
  const bin = process.env.SYNVORA_PG_BIN || (win ? 'C:/Program Files/PostgreSQL/18/bin' : '');
  const run = (name, args) => execFileSync(path.join(bin, name + (win ? '.exe' : '')), args,
    { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'], timeout: 60000 });
  let started = false, admin, hub, browser;
  try {
    const reserve = net.createServer();
    reserve.listen(0, '127.0.0.1');
    await once(reserve, 'listening');
    const port = reserve.address().port;
    reserve.close();
    fs.writeFileSync(secret, password + '\n', { mode: 0o600 });
    run('initdb', ['-D', data, '-U', 'fixture', '--pwfile=' + secret, '--auth=scram-sha-256', '--no-locale', '-E', 'UTF8']);
    fs.unlinkSync(secret);
    run('pg_ctl', ['-D', data, '-l', path.join(temp, 'log'), '-o', '-h 127.0.0.1 -p ' + port, '-w', 'start']);
    started = true;
    admin = new Client({ host: '127.0.0.1', port, user: 'fixture', password, database: 'postgres', ssl: false });
    await admin.connect();
    await admin.query("CREATE ROLE reader LOGIN PASSWORD '" + login + "'");
    await admin.query('CREATE TABLE "Campus marks" ("Student" text, score integer); CREATE TABLE private_records(id int)');
    await admin.query('INSERT INTO "Campus marks" SELECT $1::text, nullif(i,2) FROM generate_series(1,30) i', ["O'Brien"]);
    await admin.query('GRANT SELECT ON "Campus marks" TO reader');
    let page, db, _id, signInAgain;
    if (process.argv[2]) {
      const { _electron } = require('../frontend/node_modules/playwright');
      const profile = path.join(temp, 'profile');
      browser = await _electron.launch({ executablePath: path.resolve(process.argv[2]),
        args: ['--user-data-dir=' + profile, '--team-loopback-only'],
        env: { ...process.env, SYNVORA_PG_HOST: '127.0.0.1', SYNVORA_PG_PORT: String(port) } });
      page = await browser.firstWindow();
      page.setDefaultTimeout(15000);
      await page.getByText('Continue on this device').click();
      await page.getByLabel('Workspace name').fill('PostgreSQL lab');
      await page.getByText('Create workspace').click();
      const info = await page.evaluate(() => window.synvoraDesktop.info());
      assert.equal(info.root, path.join(profile, 'Libraries'));
      const contents = () => {
        const connection = new (require('node:sqlite').DatabaseSync)(path.join(info.root, info.current), { readOnly: true });
        try { return connection.prepare('SELECT project,history FROM workspaces').all(); }
        finally { connection.close(); }
      };
      db = { workspace: contents, versions: contents };
    } else {
      db = sqliteStore(':memory:');
      hub = createHub({ db, vaultKey:randomBytes(32).toString('base64'), teamLoopback: true });
      hub.server.listen(0, '127.0.0.1');
      await once(hub.server, 'listening');
      const origin = 'http://127.0.0.1:' + hub.server.address().port;
      browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || (win ? 'chrome' : undefined) });
      page = await browser.newPage({ viewport: { width: 1400, height: 920 } });
      page.setDefaultTimeout(12000);
      const post = async (route, body) => {
        const response = await page.request.post(origin + '/api/' + route, { data: body, headers: { Origin: origin } });
        assert.ok(response.ok(), String(response.status()));
        return response.json();
      };
      const account = { email: 'pg-check@example.org', password: login };
      await post('register', account);
      signInAgain = async () => {
        await post('logout', {});
        await post('login', account);
        await page.goto(origin);
      };
      ({ _id } = await post('workspaces', { name: 'PostgreSQL lab' }));
      Object.assign(process.env, { SYNVORA_PG_WORKSPACE: _id, SYNVORA_PG_HOST: '127.0.0.1', SYNVORA_PG_PORT: String(port) });
      await page.goto(origin);
      await page.getByText('PostgreSQL lab', { exact: true }).click();
    }
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Database').click();
    await button('Access').click();
    await button('Only me').click();
    await button('Save access').click();
    await expect(page.getByText('Only you', { exact: true })).toBeVisible();
    await button('PostgreSQL').click();
    await page.getByLabel('Database name').fill('postgres');
    await page.getByLabel('Username').fill('reader');
    await page.getByLabel('Password', { exact: true }).fill(login);
    await button('Connect').click();
    const tables = page.getByLabel('Source table');
    await expect(tables).toContainText('Campus marks');
    await expect(tables).not.toContainText('private_records');
    await tables.selectOption({ label: 'public.Campus marks' });
    await expect(page.getByLabel('PostgreSQL preview')).toContainText("O'Brien");
    assert.ok(!JSON.stringify(db.workspace(_id)).includes("O'Brien"));
    await button('Direct SQL').click();
    await page.getByLabel('External SQL', { exact: true }).fill('WITH scores AS (SELECT * FROM "Campus marks") SELECT "Student",score FROM scores WHERE score=$1;');
    await page.getByLabel('Query parameters').fill('[12]');
    await button('Run external SQL').click();
    await expect(page.getByLabel('External SQL results')).toContainText("O'Brien");
    await page.getByLabel('External SQL', { exact: true }).fill('SELECT generate_series(1,105) AS n');
    await page.getByLabel('Query parameters').fill('[]');
    await button('Run external SQL').click();
    await expect(page.getByText(/100 rows · .*clipped/)).toBeVisible();
    await button('Browse tables').click();
    await button('Next page').click();
    await expect(page.getByText('5 rows · Page 2')).toBeVisible();
    await button('Previous page').click();
    await expect(page.getByText('25 rows · Page 1')).toBeVisible();
    page.once('dialog', d => d.accept());
    await button('Copy page to project').click();
    await expect(page.getByLabel('Database rows')).toContainText("O'Brien");
    await expect(page.getByLabel('Database rows')).toContainText('NULL');
    assert.equal((await admin.query('SELECT count(*) FROM "Campus marks"')).rows[0].count, '30');
    assert.ok(!JSON.stringify([db.workspace(_id), db.versions(_id)]).includes(login));
    assert.ok(!await page.evaluate(p => JSON.stringify(localStorage).includes(p), login));
    await expect.poll(async () => (await admin.query("SELECT count(*) FROM pg_stat_activity WHERE usename='reader'")).rows[0].count).toBe('0');
    await admin.query('GRANT INSERT,UPDATE,DELETE ON "Campus marks" TO reader');
    const open = async (save = false) => {
      await page.getByLabel('Database name').fill('postgres');
      await page.getByLabel('Username').fill('reader');
      await page.getByLabel('Password', { exact: true }).fill(login);
      if (save) await page.getByLabel('Save login on this host').check();
      await page.getByLabel('Allow PostgreSQL writes').check();
      await button('Connect').click();
      await tables.selectOption({ label: 'public.Campus marks' });
      await expect(page.getByLabel('PostgreSQL preview')).toContainText("O'Brien");
    };
    await button('PostgreSQL').click();
    await open();
    await button('Edit').first().click();
    await page.getByLabel('score', { exact: true }).fill('100');
    await admin.query('UPDATE "Campus marks" SET score=11 WHERE score=1');
    page.once('dialog', d => d.accept());
    await button('Save to PostgreSQL').click();
    await expect(page.getByText(/row changed/)).toBeVisible();
    await open();
    await button('Edit').first().click();
    await page.getByLabel('Student', { exact: true }).fill("Kay's");
    page.once('dialog', d => d.accept());
    await button('Save to PostgreSQL').click();
    await expect(page.getByText('PostgreSQL update completed.')).toBeVisible();
    await button('Add source row').click();
    await page.getByLabel('Student', { exact: true }).fill('inserted');
    page.once('dialog', d => d.accept());
    await button('Save to PostgreSQL').click();
    await expect(page.getByText('PostgreSQL insert completed.')).toBeVisible();
    await button('Next page').click();
    await expect(page.getByLabel('PostgreSQL preview')).toContainText("Kay's");
    await page.getByRole('row').filter({ hasText: 'inserted' }).getByRole('button').click();
    page.once('dialog', d => d.accept());
    await button('Delete source row').click();
    await expect(page.getByText('PostgreSQL delete completed.')).toBeVisible();
    await page.getByLabel('New project table').fill('all_marks');
    page.once('dialog', d => d.accept());
    await button('Copy full table').click();
    await expect(page.getByText('Copied 30 PostgreSQL rows to all_marks.')).toBeVisible();
    assert.equal((await admin.query('SELECT count(*) FROM "Campus marks" WHERE score=100')).rows[0].count, '0');
    await button('Activity').click();
    await expect(page.getByLabel('Database audit log')).toContainText('PostgreSQL delete');
    await expect(page.getByLabel('Database audit log')).not.toContainText("Kay's");
    await button('Back to tables').click();
    await button('PostgreSQL').click();
    await open();
    await page.getByLabel('New project table').fill('pg_live');
    page.once('dialog', d => d.accept());
    await button('Start live sync').click();
    const sync = page.getByRole('region', { name: 'Live sync status' });
    await expect(sync).toContainText('30 rows');
    await expect(page.getByRole('button', { name: 'Stop sync' })).toBeVisible();
    await button('Close database').click();
    await admin.query('INSERT INTO "Campus marks" VALUES ($1, 99)', ['new grade']);
    await button('Database').click();
    await button('Sync now').click();
    await expect(sync).toContainText('31 rows');
    await button('SQL workspace').click();
    await page.getByLabel('SQL editor').fill("UPDATE pg_live SET score='local' WHERE score='99'");
    await page.getByLabel('SQL editor').press('Control+Enter');
    await expect(page.getByText(/1 statement · 1 row changed/)).toBeVisible();
    await button('Sync now').click();
    await expect(sync).toContainText('preserve local changes');
    await page.getByLabel('SQL editor').fill("SELECT score FROM pg_live WHERE score='local'");
    await page.getByLabel('SQL editor').press('Control+Enter');
    await expect(page.getByLabel('SQL result 1')).toContainText('local');
    await button('Back to tables').click();
    await admin.query("CREATE TABLE public.sync_people(id int PRIMARY KEY, score int, note varchar(50))");
    await admin.query("INSERT INTO public.sync_people VALUES(1,80,'first'),(2,70,'second')");
    await admin.query("GRANT SELECT,INSERT,UPDATE,DELETE ON public.sync_people TO reader");
    await button('PostgreSQL').click();
    await open(true);
    await tables.selectOption({ label: 'public.sync_people' });
    await page.getByLabel('Keep syncing in the background').check();
    await page.getByLabel('Start this link automatically').check();
    await page.getByLabel('Two-way sync').check();
    await page.getByLabel('New project table').fill('people_live');
    await page.getByLabel('Check source').selectOption('60');
    page.once('dialog', d => d.accept());
    await button('Start live sync').click();
    const people = page.getByRole('region', { name: 'Live sync status' }).filter({ hasText: 'people_live' });
    const control = name => people.getByRole('button', { name, exact: true });
    await expect(people).toContainText('2 rows');
    await expect(people).toContainText('Background');
    await control('Pause sync').click();
    await expect(people).toContainText('Paused.');
    await control('Resume sync').click();
    await expect(people).toContainText('Live ·');
    // End only this fixture's reader connection, on its isolated cluster.
    await admin.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename='reader'");
    await control('Sync now').click();
    await expect(people).toContainText('Reconnecting');
    await expect(people).toContainText('Live ·', { timeout:18000 });
    console.log('Saved PostgreSQL link paused, resumed and reconnected after the test connection ended.');
    await button('SQL workspace').click();
    const sql = page.getByLabel('SQL editor');
    await sql.fill("UPDATE people_live SET score='90' WHERE id='1'");
    await sql.press('Control+Enter');
    await expect(page.getByText(/1 statement · 1 row changed/)).toBeVisible();
    await admin.query("UPDATE public.sync_people SET score=85 WHERE id=1");
    await button('Back to tables').click();
    await control('Sync now').click();
    await expect(people).toContainText('Owner review required');
    await control('Review changes').click();
    const comparison = page.getByLabel('Compare sync values');
    await expect(comparison).toContainText('90');
    await expect(control('Apply reviewed changes')).toBeDisabled();
    await page.getByLabel('Resolve score').selectOption('project');
    await admin.query("UPDATE public.sync_people SET score=86 WHERE id=1");
    page.once('dialog', d => d.accept());
    await control('Apply reviewed changes').click();
    await expect(people).toContainText('Source changed since review');
    assert.equal((await admin.query('SELECT score FROM public.sync_people WHERE id=1')).rows[0].score, 86);
    await control('Sync now').click();
    await expect(people).toContainText('Owner review required');
    await control('Review changes').click();
    await expect(comparison).toContainText('86');
    await page.getByLabel('Resolve score').selectOption('custom');
    await page.getByLabel('Custom score').fill('95');
    page.once('dialog', d => d.accept());
    await control('Apply reviewed changes').click();
    await expect(people).toContainText('Applied · 1 source change');
    assert.equal((await admin.query('SELECT score FROM public.sync_people WHERE id=1')).rows[0].score, 95);
    await button('people_live').click();
    await expect(page.getByLabel('Database rows')).toContainText('95');
    await button('SQL workspace').click();
    await sql.fill("DELETE FROM people_live WHERE id='1'; UPDATE people_live SET score='invalid' WHERE id='2'");
    await sql.press('Control+Enter');
    await expect(page.getByText(/2 statements · 2 rows changed/)).toBeVisible();
    await button('Back to tables').click();
    await control('Sync now').click();
    await expect(people).toContainText('Owner review required');
    await control('Review changes').click();
    await expect(comparison).toBeVisible();
    await control('Next change').click();
    await expect(comparison).toBeVisible();
    page.once('dialog', d => d.accept());
    await control('Apply reviewed changes').click();
    await expect(people).toContainText('Source rejected the batch');
    assert.deepEqual((await admin.query('SELECT score FROM public.sync_people ORDER BY id')).rows,
      [{ score: 95 }, { score: 70 }]);
    console.log('PostgreSQL two-way sync verified. Stale review rejected, custom resolution saved on both sides and invalid multi-row batch rolled back.');
    if (process.argv[2]) {
      await browser.close();
      const { _electron } = require('../frontend/node_modules/playwright');
      const profile = path.join(temp, 'profile');
      browser = await _electron.launch({ executablePath: path.resolve(process.argv[2]),
        args: ['--user-data-dir=' + profile, '--team-loopback-only'],
        env: { ...process.env, SYNVORA_PG_HOST: '127.0.0.1', SYNVORA_PG_PORT: String(port) } });
      page = await browser.firstWindow();
      page.setDefaultTimeout(15000);
      await page.getByText('Continue on this device').click();
    } else {
      await button('Close database').click();
      await page.getByTitle('All workspaces').click();
      await signInAgain();
    }
    await button('Sync Center').click();
    const center = page.getByRole('dialog', {name:'Sync Center'});
    await expect(center.getByText('Review needed', {exact:true})).toBeVisible({timeout:18000});
    await expect(center.getByLabel('Start at sign-in')).toBeChecked();
    await expect(center).toContainText('2 changes awaiting owner review');
    await expect(center).not.toContainText(login);
    await expect(center).not.toContainText('invalid');
    if (!process.argv[2] && process.env.SYNVORA_CAPTURE_CENTER === '1') {
      await page.screenshot({ path:'release/v115-review.png' });
    }
    await center.getByRole('button',{name:'Open for review'}).click();
    console.log('Sign-in restored the pending review before opening a workspace.');
    const restored = page.getByRole('region', { name:'Live sync status' }).filter({hasText:'people_live'});
    await expect(restored).toContainText('Owner review required', { timeout:15000 });
    await expect(restored).toContainText('2 changes');
    await button('PostgreSQL').click();
    await button('Connect with saved login').click();
    await expect(page.getByLabel('Source table')).toContainText('public.sync_people');
    await expect(button('Add source row')).toHaveCount(0);
    page.once('dialog', d => d.accept());
    await button('Forget connection').click();
    await expect(page.getByLabel('Database name')).toBeVisible();
    await expect(restored).toContainText('Stopped.');
    console.log('Reopened with pending edits, connected with a saved login and removed its links.');
    console.log('PostgreSQL passed. Bound CTE, result cap, CRUD, stale write, full import, manual sync and protection of local changes verified.');
  } finally {
    try { await browser?.close(); await hub?.close(); await admin?.end(); }
    finally {
      if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
      if (path.dirname(temp) === path.resolve(os.tmpdir()) && path.basename(temp).startsWith('synvora-pg-'))
        fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });
