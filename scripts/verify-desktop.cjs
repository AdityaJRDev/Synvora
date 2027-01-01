// Run against a trusted, unpacked Windows build with Chrome installed.
// node scripts/verify-desktop.cjs <Synvora.exe> <student|team> [one-way delay in ms]
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { once } = require('node:events');
const { createServer, connect } = require('node:net');
const { _electron, chromium } = require('../frontend/node_modules/playwright');
const { expect } = require('../frontend/node_modules/@playwright/test');
const { unzipSync } = require('../frontend/node_modules/fflate');
const { version } = require('../package.json');
const { verify } = require('../desktop/installation.cjs');
const [, , binary, mode, latency] = process.argv;
const delay = Number(latency ?? 0);
if (
  !binary ||
  !['student', 'team'].includes(mode) ||
  (mode === 'student' && latency !== undefined) ||
  !Number.isInteger(delay) ||
  delay < 0 ||
  delay > 1000 ||
  process.argv.length > 5
) {
  throw new Error(
    'Usage: node scripts/verify-desktop.cjs <Synvora.exe> <student|team> [one-way delay in ms, 0-1000]'
  );
}
const executablePath = path.resolve(binary);
const base = path.resolve(__dirname, '../desktop/.test-data');
let checkedFiles, dir;
const apps = new Set();
const external = new Set();
const errors = [];
const started = Date.now();
function pass(msg) {
  console.log(Math.round((Date.now() - started) / 1000) + 's', msg);
}
const btn = (page, name) => page.getByRole('button', { name, exact: true });
const click = (page, name) => btn(page, name).click();
async function boot(name) {
  const profile = path.join(dir, name);
  const app = await _electron.launch({
    executablePath,
    args: [
      '--user-data-dir=' + profile,
      '--team-loopback-only',
      '--force-renderer-accessibility',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
    ],
  });
  apps.add(app);
  const page = await app.firstWindow({ timeout: 30000 });
  page.on('pageerror', (e) => errors.push(e.name));
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (/^https?:$/.test(url.protocol) && !['127.0.0.1', 'localhost'].includes(url.hostname))
      external.add(url.hostname);
  });
  page.setDefaultTimeout(12000);
  await page.getByText('Continue on this device').waitFor();
  const info = await page.evaluate(() => window.synvoraDesktop.info());
  assert.equal(info.version, version);
  assert.equal(info.checkedFiles, checkedFiles);
  assert.equal(info.root, path.join(profile, 'Libraries'));
  await page.getByText('Continue on this device').click();
  await expect(page.getByLabel('Workspace name')).toBeVisible({ timeout: 15000 });
  return {
    app,
    page,
    close: async () => {
      await app.close();
      apps.delete(app);
    },
  };
}
async function student() {
  const { app, page: p, close } = await boot('student');
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.setSize(780, 620);
    win.webContents.setZoomFactor(1.25);
  });
  await p.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Accessibility.enable');
  async function ax(name, role) {
    await expect
      .poll(async () => {
        const { nodes } = await cdp.send('Accessibility.getFullAXTree');
        return nodes.some((n) => !n.ignored && n.name?.value === name && n.role?.value === role);
      })
      .toBe(true);
  }
  async function activate(name, back = false) {
    const target = btn(p, name);
    await target.waitFor();
    for (let i = 0; i < 70; i++) {
      if (await target.evaluate((el) => el === document.activeElement)) {
        await expect(target).toBeInViewport();
        assert(
          await target.evaluate(
            (el) => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none'
          )
        );
        await p.keyboard.press('Enter');
        return;
      }
      if (await p.locator('.cm-content:focus').count()) await p.keyboard.press('Escape');
      await p.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    }
    throw Error('No keyboard access to ' + name);
  }
  pass('Verified packaged startup and isolated library');
  await ax('Start walkthrough', 'button');
  await p.keyboard.press('F1');
  await ax('Help and settings', 'dialog');
  await ax('Search help', 'searchbox');
  await p.keyboard.type('recover');
  await p.keyboard.press('Escape');
  await expect(p.getByRole('dialog')).toBeHidden();
  await activate('Start walkthrough');
  await ax('Website walkthrough', 'region');
  await activate('Select title');
  await expect(p.getByLabel('Code editor for main.js')).toBeFocused();
  await ax('Code editor for main.js', 'textbox');
  await expect.poll(() => p.evaluate(() => getSelection().toString())).toBe('Robotics lab');
  await p.keyboard.type('Coding club');
  await p.keyboard.press('Control+s');
  await activate('Preview saved site', true);
  await expect(p.frameLocator('iframe').getByText('Coding club')).toBeVisible({ timeout: 15000 });
  pass(
    'Keyboard-only editing and preview with forced colors, 125% zoom, 4x CPU throttling and accessible control names'
  );
  const zip = path.join(dir, 'submission.zip');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ filePath });
  }, zip);
  await activate('Export website');
  await activate('Source files (.zip)');
  await expect.poll(() => fs.existsSync(zip) && fs.statSync(zip).size > 0).toBe(true);
  await expect(p.getByRole('region', { name: 'Website walkthrough' })).toContainText('Complete');
  await close();
  const files = unzipSync(fs.readFileSync(zip));
  assert.deepEqual(Object.keys(files).sort(), ['index.html', 'main.js', 'styles/', 'styles/site.css']);
  delete files['styles/'];
  const folder = path.join(dir, 'Offline site');
  fs.mkdirSync(path.join(folder, 'styles'), { recursive: true });
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), data);
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const site = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
    await site.goto(pathToFileURL(path.join(folder, 'index.html')).href);
    await expect(site.getByText('Coding club')).toBeVisible();
    await expect(site.locator('article')).toHaveCount(3);
    await site.getByRole('combobox').selectOption('Arts');
    await expect(site.locator('article')).toHaveText([/Acoustic night/]);
    assert(await site.evaluate(() => document.body.scrollWidth <= innerWidth));
    pass('Extracted ZIP opened via file URL in offline Chrome with responsive layout and working filters');
  } finally {
    await browser.close();
  }
  const reopened = await boot('student');
  await reopened.page.getByText('My first website', { exact: true }).click();
  await click(reopened.page, 'Open main.js');
  await expect(reopened.page.locator('.cm-content')).toContainText('Coding club');
  pass('Saved work survived desktop restart');
}

// Local transport fault injection. Keep TLS end to end and limit the listener to loopback.
async function relayFor(invite, delay) {
  const fields = invite.split('~'),
    host = '127.0.0.1';
  assert.equal(fields[1], host);
  const port = Number(fields[2]);
  let offline = false;
  const links = new Set();
  const server = createServer((client) => {
    if (offline) return client.destroy();
    const upstream = connect(port, host);
    const timers = new Set();
    function drop() {
      for (const t of timers) clearTimeout(t);
      client.destroy();
      upstream.destroy();
      links.delete(drop);
    }
    links.add(drop);
    for (const [from, to] of [
      [client, upstream],
      [upstream, client],
    ]) {
      from.on('error', drop).on('close', drop);
      from.on('data', (data) => {
        const t = setTimeout(() => {
          timers.delete(t);
          if (!to.destroyed) to.write(data);
        }, delay);
        timers.add(t);
      });
    }
  });
  server.listen(0, host);
  await once(server, 'listening');
  fields[2] = server.address().port;
  return {
    invite: fields.join('~'),
    disconnect() {
      offline = true;
      for (const drop of links) drop();
    },
    resume() {
      offline = false;
    },
    close() {
      this.disconnect();
      server.close();
    },
  };
}

async function team() {
  const host = await boot('host'),
    guest = await boot('guest');
  const h = host.page,
    g = guest.page;
  assert.notEqual(h.url(), g.url());
  pass(
    'Two packaged instances, independent services and SQLite libraries. Added one-way latency ' + delay + 'ms'
  );
  const code = (p) => p.locator('.cm-content');
  const send = async (p, msg) => {
    const box = p.getByLabel('Team message', { exact: true });
    await box.fill(msg);
    await box.press('Enter');
    await expect(p.getByText(msg, { exact: true })).toBeVisible();
  };
  async function request(invite) {
    await click(g, 'Join team');
    await g.getByLabel('Display name').fill('Pilot guest');
    await g.getByLabel('Invite code').fill(invite);
    await click(g, 'Request access');
  }
  async function pair(invite, approve) {
    await request(invite);
    const list = h.locator('.guestList');
    // Allow the six-second LAN connection attempt to complete before checking
    // the rendered prompt. Never log the invitation or either approval number.
    await expect.poll(async () => {
      if (await g.getByRole('alert').count()) return 'guest reported an error';
      if (!(await list.count())) return 'waiting for host request';
      return /\d{6}/.test(await list.innerText()) ? 'ready' : 'no pending guest';
    }, { timeout: 10000, message: 'Waiting for a host approval prompt' }).toBe('ready');
    const check = (await list.innerText()).match(/\d{6}/)[0];
    await expect.poll(async () => (await g.locator('header').innerText())
      .includes('Waiting for host approval · ' + check), { message: 'Guest and host approval digits match' }).toBe(true);
    await expect(code(g)).toHaveCount(0);
    await click(h, approve ? 'Approve' : 'Decline');
    if (approve) await expect(g.locator('header')).toContainText('2 online');
  }
  async function issue(role) {
    await h.getByLabel('Guest role').selectOption(role);
    await click(h, 'Create invite');
    return h.getByLabel(new RegExp('One-time ' + role + ' invite')).inputValue();
  }
  const edit = async (p, txt) => {
    await code(p).focus();
    await p.keyboard.press('Control+End');
    await p.keyboard.insertText(txt);
  };
  const save = async (p) => {
    await click(p, 'Save');
    await expect(p.getByText('Saved', { exact: true })).toBeVisible();
  };
  await click(h, 'Campus events');
  await click(h, 'New file');
  await h.getByLabel('Project path').fill('about.html');
  await click(h, 'Create');
  await edit(h, '<h1>About campus</h1>');
  await save(h);
  await click(h, 'Open index.html');
  await click(h, 'Share');
  await click(h, 'Start sharing');
  const denied = await issue('viewer');
  await pair(denied, false);
  await expect(g.getByRole('alert')).toContainText('declined');
  await click(g, 'Back to workspaces');
  await request(denied);
  await expect(g.getByRole('alert')).toContainText('expired invite');
  await expect(code(g)).toHaveCount(0);
  await click(g, 'Back to workspaces');
  await pair(await issue('viewer'), true);
  await click(h, 'Close');
  await expect(g.getByText('Viewer · read only')).toBeVisible();
  for (const name of ['Run', 'Co-edit', 'Save']) await expect(btn(g, name)).toHaveCount(0);
  pass('Decline, expired invite, matching approval digits and viewer restrictions');
  await click(h, 'Preview');
  await h.getByLabel('Preview page').selectOption({ label: 'index.html' });
  await expect(h.frameLocator('iframe').locator('article')).toHaveCount(3);
  await click(h, 'Present');
  await click(h, 'Present saved site');
  await click(g, 'Follow demo');
  await click(g, 'Follow saved site');
  await expect(g.frameLocator('iframe').locator('article')).toHaveCount(3);
  await expect(btn(g, 'Present')).toHaveCount(0);
  await h.getByLabel('Preview page').selectOption({ label: 'about.html' });
  await expect(g.frameLocator('iframe').getByText('About campus')).toBeVisible();
  await click(h, 'Open main.js');
  await edit(h, '\n// demonstration finished');
  await save(h);
  await expect(g.locator('iframe')).toHaveCount(0);
  pass('Viewer followed a saved site and page change. Host save ended the demonstration');
  for (const p of [h, g])
    if (await p.getByTitle('Dismiss', { exact: true }).count())
      await p.getByTitle('Dismiss', { exact: true }).click();
  await click(h, 'Sharing');
  await click(h, 'Remove');
  await expect(g.locator('header')).toContainText('Session ended');
  await g.getByTitle('All workspaces').click();
  const originalInvite = await issue('editor');
  const link = await relayFor(originalInvite, delay);
  try {
    await pair(link.invite, true);
    await click(h, 'Close');
    await click(g, 'Open about.html');
    await edit(g, '<!-- guest save -->');
    await save(g);
    await expect(h.getByLabel('Code editor for main.js')).toBeVisible();
    await edit(h, '\n// host save');
    await save(h);
    await expect(code(h)).toContainText('host save');
    await click(h, 'Open about.html');
    await expect(code(h)).toContainText('guest save');
    await click(g, 'Open main.js');
    await code(g).focus();
    await g.keyboard.press('Control+End');
    await expect(code(g)).toContainText('host save');
    await click(h, 'Open main.js');
    await edit(g, ' // pending guest');
    await edit(h, ' // saved host');
    await save(h);
    await expect(btn(g, 'Save a copy')).toBeVisible();
    await expect(code(g)).toContainText('pending guest');
    g.once('dialog', (d) => d.accept());
    await click(g, 'Load theirs');
    await expect(code(g)).toContainText('saved host');
    pass(
      'Different-file saves and same-file conflict with unsaved guest draft retained until explicit choice'
    );
    await click(g, 'Share typing');
    await code(g).focus();
    await g.keyboard.press('Control+a');
    await g.keyboard.insertText('console.log("Team test")');
    await click(h, 'Watch live');
    await expect(code(h)).toContainText('Team test');
    await click(g, 'Run');
    await expect(h.locator('.output pre')).toHaveText('Team test');
    await send(g, 'Shared message');
    await expect(h.getByText('Shared message')).toBeVisible();
    for (const p of [h, g]) {
      await click(p, 'Co-edit');
      await expect(p.getByText('Synced', { exact: true })).toBeVisible();
    }
    const original = await code(h).textContent();
    await Promise.all([edit(h, ' // first'), edit(g, ' // second')]);
    for (const p of [h, g]) {
      await expect(code(p)).toContainText('first');
      await expect(code(p)).toContainText('second');
      await expect(p.getByText('Synced', { exact: true })).toBeVisible();
    }
    await expect(code(g)).toHaveText(await code(h).textContent());
    await g.getByTitle('Undo my edit').click();
    await expect(code(h)).toHaveText(original + ' // first');
    await expect(g.getByText('Synced', { exact: true })).toBeVisible();
    pass('Live typing, shared execution, chat, same-line simultaneous edits and per-author undo');
    link.disconnect();
    await expect(g.getByText(/Offline · edits kept/)).toBeVisible();
    await edit(g, ' GUEST');
    await edit(h, ' HOST');
    await expect(code(g)).toHaveText(original + ' // first GUEST');
    await expect(code(h)).toHaveText(original + ' // first HOST');
    await expect(h.getByText('Synced', { exact: true })).toBeVisible();
    link.resume();
    const final = original + ' // first HOST GUEST';
    for (const p of [g, h]) {
      await expect(code(p)).toHaveText(final, { timeout: 18000 });
      await expect(p.getByText('Synced', { exact: true })).toBeVisible();
    }
    for (const p of [g, h]) await click(p, 'Leave co-edit');
    await click(h, 'Sharing');
    await click(h, 'Remove');
    await expect(g.locator('header')).toContainText('Session ended');
    await click(h, 'Close');
    await send(h, 'Private after removal');
    await click(h, 'Sharing');
    await click(h, 'Stop sharing');
    await expect(g.getByText('Private after removal')).toHaveCount(0);
    await g.getByTitle('All workspaces').click();
    await request(originalInvite);
    await expect(g.getByRole('alert')).toBeVisible({ timeout: 15000 });
    await expect(code(g)).toHaveCount(0);
    await host.close();
    const reopened = await boot('host');
    await btn(reopened.page, 'Campus events Owner').click();
    await click(reopened.page, 'Open main.js');
    await expect(code(reopened.page)).toHaveText(final);
    pass(
      'Transport interruption, exact-once convergence, removal, old invitation rejection and persistent edits after restart'
    );
  } finally {
    link.close();
  }
}
async function run() {
  checkedFiles = await verify(path.join(path.dirname(executablePath), 'resources'), version);
  fs.mkdirSync(base, { recursive: true });
  dir = fs.mkdtempSync(path.join(base, 'trial-'));
  try {
    if (mode === 'student') await student();
    else await team();
    assert.equal(external.size, 0);
    assert.deepEqual(errors, []);
    pass('PASS. No external HTTP requests observed on the attached pages or uncaught page errors.');
  } finally {
    for (const app of apps) await app.close().catch(() => {});
    const resolved = fs.realpathSync(dir);
    if (path.dirname(resolved) === fs.realpathSync(base) && path.basename(resolved) === path.basename(dir)) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
}
run().catch((e) => {
  console.error(e.stack.replace(/[A-Za-z0-9~_-]{40,}/g, '[redacted]'));
  process.exitCode = 1;
});
