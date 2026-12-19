'use strict';
const { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { openStore } = require('./save-store.cjs');

const dataRoot = path.resolve(process.env.METRO_GAME_DATA_DIR || path.join(process.env.LOCALAPPDATA || app.getPath('appData'), 'MetroGame', '存档'));
const appRoot = path.dirname(dataRoot);
const sessionFolder = path.join(appRoot, 'BrowserData');
const gameRoot = path.join(__dirname, 'game');
const home = 'metro://game/index.html';
let window, store, closeRequested = false, closeAllowed = false;

fs.mkdirSync(sessionFolder, { recursive: true });
app.setPath('userData', sessionFolder);
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('enable-gpu-rasterization');
protocol.registerSchemesAsPrivileged([{ scheme: 'metro', privileges: {
  standard: true, secure: true, supportFetchAPI: true, corsEnabled: true,
} }]);

function isGame(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'metro:' && parsed.host === 'game';
  } catch { return false; }
}

function checkSender(event) {
  if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame ||
      !isGame(event.senderFrame.url)) throw Error('本机存档请求来源无效');
}

function bind(channel, handler, synchronous = false) {
  const name = 'metro:' + channel;
  if (synchronous) {
    ipcMain.on(name, (event, ...args) => {
      try {
        checkSender(event);
        event.returnValue = { ok: true, value: handler(...args) };
      } catch (error) { event.returnValue = { ok: false, error: error.message }; }
    });
  } else ipcMain.handle(name, (event, ...args) => {
    checkSender(event);
    return handler(...args);
  });
}

if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(() => {
  try { store = openStore(dataRoot); }
  catch (error) {
    dialog.showErrorBox('存档目录无法打开', error.message + '\n\n' + dataRoot);
    app.quit();
    return;
  }
  protocol.handle('metro', request => {
    if (!isGame(request.url)) return new Response(null, { status: 404 });
    try {
      const relative = decodeURIComponent(new URL(request.url).pathname.slice(1));
      const file = path.resolve(gameRoot, relative || 'index.html');
      const within = path.relative(gameRoot, file);
      if (within.startsWith('..') || path.isAbsolute(within)) return new Response(null, { status: 404 });
      return net.fetch(pathToFileURL(file).href);
    } catch { return new Response(null, { status: 404 }); }
  });

  bind('index', store.readIndex, true);
  bind('write-index', store.writeIndex, true);
  bind('put', store.put);
  bind('get', store.get);
  bind('remove', store.remove);
  bind('import-files', store.importFiles);
  bind('finish-import', store.finishImport);
  bind('open-saves', () => shell.openPath(store.root));
  ipcMain.on('metro:complete-close', (event, ok, message) => {
    checkSender(event);
    if (!closeRequested) return;
    if (!ok) {
      closeRequested = false;
      dialog.showErrorBox('存档未写入，游戏仍在运行', String(message || '保存失败'));
      return;
    }
    closeAllowed = true;
    window.close();
  });

  window = new BrowserWindow({
    title: '城市与地铁 · Metro Game', width: 1440, height: 950, minWidth: 720, minHeight: 540,
    show: false, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  window.setMenu(null);
  window.webContents.session.setPermissionRequestHandler((contents, permission, callback) => callback(false));
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => { if (!isGame(url)) event.preventDefault(); });
  let ready = false;
  window.webContents.once('did-finish-load', () => { ready = true; });
  window.webContents.on('render-process-gone', () => { ready = false; closeRequested = false; });
  window.on('close', event => {
    if (!ready || closeAllowed) return;
    event.preventDefault();
    if (closeRequested) return;
    closeRequested = true;
    window.webContents.send('metro:request-close');
  });
  window.once('ready-to-show', () => {
    window.show();
    if (store.recovery) void dialog.showMessageBox(window, { message: store.recovery });
  });
  window.loadURL(home).catch(error => {
    dialog.showErrorBox('无法启动 Metro Game', error.message);
    app.quit();
  });
});

app.on('second-instance', () => {
  if (window && !window.isDestroyed()) { if (window.isMinimized()) window.restore(); window.focus(); }
});
app.on('window-all-closed', () => app.quit());
