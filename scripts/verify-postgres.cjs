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
    let page, db, _id;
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
      hub = createHub({ db, teamLoopback: true });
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
      await post('register', { email: 'pg-check@example.org', password: login });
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
    const open = async () => {
      await page.getByLabel('Database name').fill('postgres');
      await page.getByLabel('Username').fill('reader');
      await page.getByLabel('Password', { exact: true }).fill(login);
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
