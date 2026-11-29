'use strict';

/**
 * Atualização automática via electron-updater.
 *
 * A URL do feed é derivada da URL de sinalização configurada pelo usuário:
 *   wss://host  -> https://host/updates
 *   ws://host   -> http://host/updates
 *
 * Assim, quando o túnel Cloudflare mudar, basta atualizar a URL de sinalização
 * no app — o canal de updates acompanha automaticamente, sem rebuild.
 */

const { app, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const { feedFromSignaling } = require('./update-url.cjs');

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 12 * 1000;

let enabled = false;
let initialized = false;
let currentState = { status: 'idle', version: '', progress: 0, message: '' };
let sendState = () => undefined;

function setState(patch) {
  currentState = { ...currentState, ...patch };
  try {
    sendState(currentState);
  } catch {
    /* janela pode estar fechando */
  }
}

function setSource(raw) {
  const url = feedFromSignaling(raw);
  if (!url) return '';
  try {
    autoUpdater.setFeedURL({ provider: 'generic', url });
  } catch (err) {
    console.error('[update] falha ao configurar feed:', err.message || err);
    return '';
  }
  return url;
}

async function check() {
  if (!enabled || !initialized) return null;
  try {
    setState({ status: 'checking', message: '' });
    const result = await autoUpdater.checkForUpdates();
    return result || null;
  } catch (err) {
    setState({ status: 'error', message: 'Não foi possível verificar atualizações.' });
    console.error('[update] check falhou:', err.message || err);
    return null;
  }
}

function registerIpc() {
  ipcMain.handle('update:get-state', () => currentState);
  ipcMain.handle('update:check', () => check());
  ipcMain.handle('update:install', () => {
    if (!enabled) return false;
    autoUpdater.quitAndInstall(false, true);
    return true;
  });
  ipcMain.handle('update:set-source', (_event, raw) => {
    return Boolean(setSource(raw));
  });
}

function initUpdater({ getSignalingUrl, onState }) {
  if (initialized) return;
  initialized = true;

  enabled = app.isPackaged || process.env.AFK_FORCE_UPDATES === '1';
  registerIpc();
  if (typeof onState === 'function') sendState = onState;

  if (!enabled) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  autoUpdater.on('checking-for-update', () => {
    setState({ status: 'checking', message: '' });
  });
  autoUpdater.on('update-available', (info) => {
    setState({ status: 'available', version: info?.version || '', progress: 0, message: '' });
  });
  autoUpdater.on('download-progress', (progress) => {
    setState({
      status: 'downloading',
      progress: Math.round(progress.percent || 0),
      message: '',
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    setState({
      status: 'downloaded',
      version: info?.version || '',
      progress: 100,
      message: '',
    });
  });
  autoUpdater.on('update-not-available', () => {
    setState({ status: 'idle', version: '', progress: 0, message: '' });
  });
  autoUpdater.on('error', (err) => {
    setState({ status: 'error', message: 'Falha ao atualizar. Tente novamente mais tarde.' });
    console.error('[update] erro:', err?.message || err);
  });

  const source = getSignalingUrl?.();
  if (source) setSource(source);

  setTimeout(() => void check(), FIRST_CHECK_DELAY_MS);
  const timer = setInterval(() => void check(), CHECK_INTERVAL_MS);
  timer.unref();
}

module.exports = { initUpdater };
