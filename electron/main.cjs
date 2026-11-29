'use strict';

const { app, BrowserWindow, ipcMain, session, desktopCapturer } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { initUpdater } = require('./updater.cjs');

const isDev = !app.isPackaged && process.env.AFK_DEV === '1';
const DEV_URL = 'http://127.0.0.1:5173';
const appIcon = path.join(__dirname, '..', 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

function getConfig() {
  const arg = process.argv.find((a) => a.startsWith('--signaling-url='));
  return {
    // Vazio quando nao ha configuracao explicita: o renderer usa entao o
    // VITE_SIGNALING_URL embutido no build ou o valor salvo pelo usuario.
    signalingUrl:
      (arg && arg.slice('--signaling-url='.length)) ||
      process.env.AFK_SIGNALING_URL ||
      '',
    turnUrl: process.env.AFK_TURN_URL || '',
    turnUsername: process.env.AFK_TURN_USERNAME || '',
    turnCredential: process.env.AFK_TURN_CREDENTIAL || '',
  };
}

function startStaticServer() {
  const root = path.join(__dirname, '..', 'dist');
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(root, rel);
    if (!filePath.startsWith(root + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    fs.readFile(filePath, (err, data) => {
      if (err) {
        // SPA fallback
        fs.readFile(path.join(root, 'index.html'), (fallbackErr, index) => {
          if (fallbackErr) {
            res.writeHead(404).end('Not found');
            return;
          }
          res.writeHead(200, { 'Content-Type': MIME['.html'] });
          res.end(index);
        });
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      res.end(data);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, url: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

let mainWindow = null;
let pendingDisplay = null; // { requestId, callback, sources, timeout }
let currentSources = [];

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'audioCapture',
  'videoCapture',
  // Nome real usado pelo Electron/Chromium (com hífen).
  'display-capture',
  // Mantido por compatibilidade com versões antigas.
  'displayCapture',
  'clipboard-read',
]);

// Um callback inválido do setDisplayMediaRequestHandler lança uma exceção no
// processo principal e deixa o ipcRenderer.invoke pendurado para sempre.
// Nunca deixar esse erro escapar: sempre responder ao renderer.
function settleDisplay(callback, streams) {
  try {
    callback(streams);
  } catch (err) {
    console.error('[display] falha ao responder getDisplayMedia:', err);
  }
}

function configurePermissions() {
  const defaultSession = session.defaultSession;

  defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));

  // O Electron nao tem um seletor nativo unico para getDisplayMedia.
  // Abrimos nosso seletor com miniaturas reais de telas/janelas do SO.
  if (typeof defaultSession.setDisplayMediaRequestHandler === 'function') {
    defaultSession.setDisplayMediaRequestHandler((request, callback) => {
      if (pendingDisplay) {
        clearTimeout(pendingDisplay.timeout);
        const previous = pendingDisplay;
        pendingDisplay = null;
        // null = cancelamento limpo; {} faz o Electron lançar TypeError.
        settleDisplay(previous.callback, null);
      }
      const requestId = crypto.randomUUID();
      const timeout = setTimeout(() => {
        if (pendingDisplay && pendingDisplay.requestId === requestId) {
          pendingDisplay = null;
          settleDisplay(callback, null);
        }
      }, 60_000);
      timeout.unref();

      // Electron 33 expõe audioRequested (algumas versões antigas usam audio).
      const audioRequested = Boolean(request.audioRequested ?? request.audio);
      pendingDisplay = {
        requestId,
        callback,
        sources: [],
        timeout,
        audioRequested,
      };
      for (const win of BrowserWindow.getAllWindows()) {
        win.webContents.send('display:request', { requestId, audio: audioRequested });
      }
    });
  }
}

async function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 840,
    minHeight: 580,
    frame: false,
    show: false,
    backgroundColor: '#111417',
    title: 'AFK Live',
    icon: fs.existsSync(appIcon) ? appIcon : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    await mainWindow.loadURL(url);
  } catch (err) {
    // Em desenvolvimento, se o Vite nao estiver disponivel, usa o build estatico.
    if (!isDev) throw err;
    const local = await startStaticServer();
    await mainWindow.loadURL(local.url);
  }
  mainWindow.show();

  initUpdater({
    getSignalingUrl: () => getConfig().signalingUrl,
    onState: (state) => {
      if (!mainWindow || mainWindow.webContents.isDestroyed()) return;
      mainWindow.webContents.send('update:state', state);
    },
  });

  const broadcastFullscreen = () => {
    if (!mainWindow || mainWindow.webContents.isDestroyed()) return;
    mainWindow.webContents.send('window:fullscreen-change', mainWindow.isFullScreen());
  };
  mainWindow.on('enter-full-screen', broadcastFullscreen);
  mainWindow.on('leave-full-screen', broadcastFullscreen);

  // F11 entra/sai da tela cheia; Esc tambem sai. Tratado no navegador para
  // funcionar mesmo quando o foco esta em um campo de texto.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !mainWindow) return;
    if (input.key === 'F11') {
      event.preventDefault();
      setFullscreen(!mainWindow.isFullScreen());
    } else if (input.key === 'Escape' && mainWindow.isFullScreen() && !pendingDisplay) {
      event.preventDefault();
      setFullscreen(false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function setFullscreen(value) {
  const win = mainWindow || BrowserWindow.getFocusedWindow();
  if (!win || win.isDestroyed()) return false;
  win.setFullScreen(value);
  return win.isFullScreen();
}

ipcMain.handle('app:get-config', () => getConfig());

ipcMain.handle('window:minimize', () => (mainWindow || BrowserWindow.getFocusedWindow())?.minimize());
ipcMain.handle('window:maximize', () => {
  const win = mainWindow || BrowserWindow.getFocusedWindow();
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.handle('window:close', () => (mainWindow || BrowserWindow.getFocusedWindow())?.close());
ipcMain.handle('window:toggle-fullscreen', () =>
  setFullscreen(!(mainWindow || BrowserWindow.getFocusedWindow())?.isFullScreen())
);
ipcMain.handle('window:is-fullscreen', () =>
  Boolean((mainWindow || BrowserWindow.getFocusedWindow())?.isFullScreen())
);

ipcMain.handle('display:get-sources', async () => {
  const sources = await desktopCapturer.getSources({
    types: ['screen', 'window'],
    thumbnailSize: { width: 320, height: 180 },
    fetchWindowIcons: false,
  });
  currentSources = sources;
  if (pendingDisplay) pendingDisplay.sources = sources;
  return sources.map((source) => ({
    id: source.id,
    name: source.name,
    type: source.type,
    thumbnail: source.thumbnail.toDataURL(),
    icon: source.appIcon && !source.appIcon.isEmpty ? source.appIcon.toDataURL() : undefined,
  }));
});

ipcMain.handle('display:choose-source', (_event, { requestId, sourceId, withAudio }) => {
  const pending = pendingDisplay;
  if (!pending || pending.requestId !== requestId) return false;
  clearTimeout(pending.timeout);
  pendingDisplay = null;

  const source = currentSources.find((s) => s.id === sourceId);
  if (!source) {
    // Cancelamento: null encerra o getDisplayMedia com CAPTURE_FAILURE sem
    // lançar exceção (passar {} quebrava o IPC e travava o botão X).
    settleDisplay(pending.callback, null);
    return false;
  }

  // Não incluir a chave "audio" quando não há áudio: um valor false é
  // rejeitado pelo Electron 33 com TypeError "audio must be ...".
  const streams = { video: source };
  const wantsLoopback =
    process.platform === 'win32' && pending.audioRequested && withAudio !== false;
  if (wantsLoopback) streams.audio = 'loopback';

  settleDisplay(pending.callback, streams);
  return true;
});

app.whenReady().then(async () => {
  configurePermissions();
  const url = isDev ? DEV_URL : (await startStaticServer()).url;
  await createWindow(url);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(url);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
