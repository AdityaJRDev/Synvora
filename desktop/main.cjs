const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, utilityProcess } = require('electron');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { checkPath } = require('../backend/project');
const { copyLibrary, libraries, desktopProfile } = require('./library.cjs');

// Give the cross-site preview its own renderer so a busy page can be stopped.
app.commandLine.appendSwitch('site-per-process');
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const current = app.getPath('userData');
  const profile = desktopProfile(app.getPath('appData'), current);
  if (profile !== current) app.setPath('userData', profile);
}

const windows = new Set();
let windowNumber = 0;
let child;
let closing = false;
let operating = false;
let origin;
let checkedFiles = 0;

function focus(win = BrowserWindow.getFocusedWindow() || windows.values().next().value) {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function fail(error) {
  if (closing) return;
  dialog.showErrorBox('Synvora could not continue', error.message + '\nYour library is in ' + app.getPath('userData'));
  app.quit();
}

// The renderer never receives the key. Fail closed when the OS vault is unavailable.
async function connectionKey() {
  if (process.platform !== 'win32') return;
  const { safeStorage } = require('electron');
  const file = path.join(app.getPath('userData'), 'connections.key');
  try {
    if (!await safeStorage.isAsyncEncryptionAvailable()) return;
    try {
      const secret = await fs.readFile(file);
      return (await safeStorage.decryptStringAsync(secret)).result;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const value = randomBytes(32).toString('base64');
    await fs.writeFile(file, await safeStorage.encryptStringAsync(value), { flag:'wx', mode:0o600 });
    return value;
  } catch { return undefined; }
}

async function startHub(database, key) {
  const vaultKey = await connectionKey();
  const script = app.isPackaged
    ? path.join(process.resourcesPath, 'hub', 'desktop', 'service.cjs')
    : path.join(__dirname, 'service.cjs');
  return new Promise((resolve, reject) => {
    const proc = utilityProcess.fork(script, [], { serviceName: 'Synvora workspace service' });
    child = proc;
    const timer = setTimeout(() => reject(new Error('Local service startup timed out.')), 20000);
    proc.once('exit', () => {
      clearTimeout(timer);
      child = null;
      if (closing) return app.quit();
      const error = new Error('The local service stopped. Reopen Synvora to reconnect.');
      if (origin) fail(error);
      else reject(error);
    });
    proc.once('message', message => {
      clearTimeout(timer);
      if (!Number.isInteger(message.port)) return reject(new Error(message.error || 'Service unavailable.'));
      resolve('http://127.0.0.1:' + message.port);
    });
    proc.postMessage({ database, key, vaultKey, teamLoopback: app.commandLine.hasSwitch('team-loopback-only') });
  });
}

function libraryActions(store, key) {
  const filters = [{ name: 'Synvora SQLite library', extensions: ['sqlite'] }];
  const current = store.active();
  const actions = {
    info: () => ({ current, libraries: store.list(), root: store.root, version: app.getVersion(), checkedFiles }),
    async newWindow() { await createWindow(key); },
    async exportProject(win, { data, format }) {
      const zip = format === 'zip';
      if (zip ? !(data instanceof Uint8Array) || data.length > 1000000
        : format !== 'synvora.json' || typeof data !== 'string' || data.length > 3200000) {
        throw new Error('Invalid project export.');
      }
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: zip ? 'Export source files' : 'Save a Synvora project copy',
        defaultPath: path.join(app.getPath('documents'), 'Project.' + format),
        filters: [{ name: zip ? 'ZIP archive' : 'Synvora project (.synvora.json)', extensions: [zip ? 'zip' : 'json'] }],
      });
      if (canceled) return {};
      if (!filePath.toLowerCase().endsWith('.' + format)) throw new Error('Use a .' + format + ' filename.');
      await fs.writeFile(filePath, data, { flag: 'wx' });
      return { saved: true };
    },
    async exportCode(win, { code, name }) {
      checkPath(name, false);
      if (name.includes('/')) throw new Error('Invalid source file name.');
      const ext = path.extname(name).toLowerCase();
      // A recovery copy can exceed the project's per-file limit. Only allow that for plain text.
      const limit = ext === '.txt' ? 500000 : 64000;
      if (typeof code !== 'string' || code.length > limit) throw new Error('Limit the file to ' + limit + ' characters.');
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: 'Save a copy of the text',
        defaultPath: path.join(app.getPath('documents'), name),
        filters: [{ name: 'Source file', extensions: [ext.slice(1)] }],
      });
      if (canceled) return {};
      if (path.extname(filePath).toLowerCase() !== ext) throw new Error('Choose a ' + ext + ' filename.');
      await fs.writeFile(filePath, code, { flag: 'wx' });
      return { saved: true };
    },
    async folder() {
      if (await shell.openPath(store.root)) throw new Error('Could not open the library folder.');
    },
    async backup(win) {
      const file = 'Synvora-' + new Date().toISOString().replaceAll(':', '-').slice(0, 19) + '.sqlite';
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        title: 'Save a private copy of all accounts and workspaces',
        defaultPath: path.join(app.getPath('documents'), file), filters,
      });
      if (canceled) return {};
      await copyLibrary(store.current(), filePath);
      return { notice: 'Backup saved to ' + filePath };
    },
    async import(win) {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: 'Import your own Synvora backup as a separate library', filters, properties: ['openFile'],
      });
      if (canceled) return {};
      const name = await store.importCopy(filePaths[0]);
      return { notice: 'Imported ' + name + '. Open it below to switch libraries.' };
    },
    async switch(win, name) {
      if (name === current || !store.list().includes(name)) return {};
      if (windows.size > 1) throw new Error('Close other Synvora windows before switching libraries.');
      const { response } = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Cancel', 'Restart Synvora'], defaultId: 0, cancelId: 0,
        message: 'Open ' + name + '?', detail: 'This signs you out. Your current library stays on this computer.',
      });
      if (response === 1) {
        store.select(name);
        operating = false;
        app.relaunch();
        app.quit();
      }
      return {};
    },
  };
  for (const [operation, action] of Object.entries(actions)) {
    ipcMain.handle('library:' + operation, async (event, arg) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!windows.has(win) || event.senderFrame !== win.webContents.mainFrame ||
          new URL(event.senderFrame.url).origin !== origin) throw new Error('Unknown window.');
      if (operating) return { error: 'Another library operation is in progress.' };
      operating = true;
      try { return (await action(win, arg)) || {}; }
      catch (err) {
        return { error: err.code === 'EEXIST' ? 'That file exists. Choose a new name.' : err.message };
      } finally { operating = false; }
    });
  }
}

async function boot() {
  if (app.isPackaged) checkedFiles = await require('./installation.cjs').verify(process.resourcesPath, app.getVersion());
  const store = libraries(path.join(app.getPath('userData'), 'Libraries'));
  try {
    store.active();
  } catch (err) {
    if (!store.list().includes(store.original)) throw err;
    const { response } = await dialog.showMessageBox({
      type: 'warning', message: 'The selected library could not be found.',
      detail: 'You can return to the original library without deleting any files.',
      buttons: ['Quit', 'Open ' + store.original], defaultId: 0, cancelId: 0,
    });
    if (response !== 1) return app.quit();
    store.select(store.original);
  }
  const key = randomBytes(32).toString('hex');
  origin = await startHub(store.current(), key);
  // Window partitions and loopback ports change on restart. Use a stable local store.
  let recovery;
  const library = store.active();
  ipcMain.on('synvora:drafts', (event, request) => {
    try {
      if (!windows.has(BrowserWindow.fromWebContents(event.sender)) ||
          event.senderFrame !== event.sender.mainFrame || new URL(event.senderFrame.url).origin !== origin)
        throw new Error('Unknown window.');
      recovery ??= require('./drafts.cjs').openDrafts(path.join(app.getPath('userData'), 'Drafts.sqlite'), library);
      event.returnValue = recovery.access(request);
    } catch { event.returnValue = null; }
  });
  app.once('quit', () => recovery?.close());
  Menu.setApplicationMenu(null);
  libraryActions(store, key);
  await createWindow(key);
}

async function createWindow(key) {
  const isolated = session.fromPartition('synvora-local-' + ++windowNumber);
  isolated.setPermissionRequestHandler((_contents, _permission, done) => done(false));
  isolated.setPermissionCheckHandler(() => false);
  isolated.on('will-download', event => event.preventDefault());
  isolated.webRequest.onBeforeRequest((details, done) => {
    const url = new URL(details.url);
    if (details.resourceType === 'subFrame') {
      const preview = url.origin === origin.replace('127.0.0.1', 'localhost') &&
        /^\/__synvora_preview\/[a-f0-9]{48}$/.test(url.pathname) && !url.search;
      return done({ cancel: !preview });
    }
    const target = url.origin;
    done({ cancel: target !== origin && target !== origin.replace('http:', 'ws:') });
  });
  await isolated.cookies.set({ url: origin, name: 'synvoraDesktop', value: key, httpOnly: true, sameSite: 'strict' });
  const win = new BrowserWindow({
    title: 'Synvora', width: 1300, height: 860, minWidth: 700, minHeight: 550, show: false,
    backgroundColor: '#101114', icon: path.join(__dirname, 'icon.ico'),
    webPreferences: {
      session: isolated, preload: path.join(__dirname, 'preload.cjs'),
      sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('will-redirect', event => event.preventDefault());
  win.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning', message: 'Close with unsaved edits?', detail: 'Check Drafts on this device when you return. Save important changes first.',
      buttons: ['Keep editing', 'Close window'], defaultId: 0, cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });
  win.on('close', event => { if (operating && !closing) event.preventDefault(); });
  windows.add(win);
  win.once('closed', () => windows.delete(win));
  let timer;
  try {
    await Promise.race([
      win.loadURL(origin),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('The local window did not load in 30 seconds. Restart Synvora.')), 30000);
      }),
    ]);
  } catch (error) {
    if (windows.size > 1 && !win.isDestroyed()) win.destroy();
    throw error;
  } finally { clearTimeout(timer); }
  focus(win);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('org.nexusworkspace.desktop');
  app.on('second-instance', () => focus());
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', event => {
    if (!child) return;
    event.preventDefault();
    if (closing) return;
    closing = true;
    child.postMessage('shutdown');
    setTimeout(() => child?.kill(), 3500).unref();
  });
  app.whenReady().then(boot).catch(fail);
}
