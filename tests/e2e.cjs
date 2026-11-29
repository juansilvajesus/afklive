'use strict';

/**
 * Teste ponta a ponta do fluxo de chamada com dois navegadores independentes.
 * Valida: geracao de codigo, entrada na sala, negociacao WebRTC e mute.
 *
 * Uso: npm run test:e2e
 * Requer Chrome/Edge instalado. Sobrescreva com AFK_BROWSER_PATH se necessario.
 */

const fs = require('fs');
const http = require('http');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..');
const SIGNAL_PORT = 3201;
process.env.AFK_SIGNAL_PORT = String(SIGNAL_PORT);

const { createServer } = require('../signaling/server.cjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function serveDist() {
  const root = path.join(ROOT, 'dist');
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    throw new Error('Rode npm run build antes do teste.');
  }
  const server = http.createServer((req, res) => {
    const name = (req.url || '/').split('?')[0];
    const file = path.join(root, name === '/' ? 'index.html' : name.replace(/^\/+/, ''));
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404).end('not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function browserPath() {
  if (process.env.AFK_BROWSER_PATH) return process.env.AFK_BROWSER_PATH;
  const candidates = [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('Chrome/Edge nao encontrado. Defina AFK_BROWSER_PATH.');
  return found;
}

(async () => {
  const { server: signalServer, wss } = await createServer();
  const staticServer = await serveDist();
  const url = `http://127.0.0.1:${staticServer.address().port}`;
  const browser = await chromium.launch({
    executablePath: browserPath(),
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--no-sandbox',
    ],
  });

  try {
    const contexts = [];
    const pages = [];
    for (let i = 0; i < 3; i += 1) {
      const context = await browser.newContext({ permissions: ['microphone'] });
      await context.addInitScript(
        `localStorage.setItem('afk.signalingUrl', 'ws://127.0.0.1:${SIGNAL_PORT}');`
      );
      if (i === 0) {
        // Simula a API do Electron para validar o fluxo do seletor de tela:
        // abrir, cancelar pelo X e escolher uma fonte.
        await context.addInitScript(() => {
          const listeners = new Set();
          let pending = null;
          const fakeStream = () => {
            const canvas = document.createElement('canvas');
            canvas.width = 320;
            canvas.height = 180;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#1e2a32';
            ctx.fillRect(0, 0, 320, 180);
            return canvas.captureStream(30);
          };
          window.electronAPI = {
            isElectron: true,
            getConfig: async () => ({ signalingUrl: '' }),
            getSources: async () => [
              {
                id: 'screen:0',
                name: 'Tela 1',
                type: 'screen',
                thumbnail:
                  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
              },
            ],
            chooseDisplaySource: async (requestId, sourceId) => {
              if (!pending || pending.requestId !== requestId) return false;
              const current = pending;
              pending = null;
              if (!sourceId) {
                const err = new Error('cancelado');
                err.name = 'NotAllowedError';
                current.reject(err);
                return false;
              }
              current.resolve(fakeStream());
              return true;
            },
            onDisplayMediaRequest: (cb) => {
              listeners.add(cb);
              return () => listeners.delete(cb);
            },
            minimize: async () => {},
            maximize: async () => {},
            close: async () => {},
          };
          navigator.mediaDevices.getDisplayMedia = () =>
            new Promise((resolve, reject) => {
              const requestId = `mock-${Date.now()}-${Math.random()}`;
              pending = { requestId, resolve, reject };
              listeners.forEach((cb) => cb({ requestId, audio: true }));
            });
        });
      }
      const page = await context.newPage();
      page.on('console', (msg) => {
        if (msg.type() === 'error') console.log(`[page${i + 1}] ${msg.text()}`);
      });
      await page.goto(url);
      contexts.push(context);
      pages.push(page);
    }

    const [host, guest, third] = pages;
    const names = ['Host', 'Convidado', 'Terceiro'];
    for (let i = 0; i < pages.length; i += 1) {
      await pages[i].getByLabel('Seu nome').fill(names[i]);
    }
    await host.waitForFunction(() => document.querySelector('.code-value')?.textContent !== '-------');
    const code = await host.locator('.code-value').textContent();
    console.log('codigo gerado:', code.trim());

    await guest.locator('.code-input').fill(code.trim());
    await guest.getByRole('button', { name: /Conectar/ }).click();
    await third.locator('.code-input').fill(code.trim());
    await third.getByRole('button', { name: /Conectar/ }).click();

    try {
      for (const page of [host, guest, third]) {
        await page.waitForFunction(
          () => document.querySelector('.status-chip')?.textContent?.includes('Conectado'),
          { timeout: 30000 }
        );
      }
    } catch (err) {
      for (const [i, page] of [host, guest, third].entries()) {
        console.log(`${names[i]} status:`, await page.locator('.status-chip').textContent());
      }
      throw err;
    }
    console.log('WebRTC conectado nos tres participantes');

    await host.getByRole('button', { name: 'Mute' }).click();
    for (const page of [guest, third]) {
      await page.waitForFunction(
        () => document.body.textContent?.includes('mutado'),
        { timeout: 5000 }
      );
    }
    console.log('mute propagado para os outros participantes');

    await host.getByRole('button', { name: 'Desmute' }).click();
    await host.waitForFunction(
      () => document.body.textContent?.includes('microfone ativo'),
      { timeout: 5000 }
    );
    console.log('desmute aplicado');

    await host.getByRole('slider', { name: 'Voz do amigo' }).waitFor();
    await host.getByRole('slider', { name: 'Som da transmissão' }).waitFor();
    console.log('controles de volume presentes');

    const preserveBtn = host.getByRole('button', { name: 'Sem perda' });
    await preserveBtn.waitFor();
    if ((await preserveBtn.getAttribute('aria-pressed')) !== 'true') {
      throw new Error('modo Sem perda deveria ser o padrao');
    }
    await preserveBtn.click();
    const adaptiveBtn = host.getByRole('button', { name: 'Adaptativo' });
    await adaptiveBtn.waitFor();
    await adaptiveBtn.click();
    console.log('alternancia Sem perda / Adaptativo OK');

    // Fluxo do seletor de tela (API do Electron simulada).
    await host.getByRole('button', { name: 'Transmitir' }).click();
    await host.locator('.source-modal').waitFor();
    await host.locator('.source-modal .icon-btn').click();
    await host.locator('.source-modal').waitFor({ state: 'detached', timeout: 5000 });
    console.log('seletor abre e o X fecha');

    await host.getByRole('button', { name: 'Transmitir' }).click();
    await host.locator('.source-modal').waitFor();
    await host.locator('.source-card').first().click();
    await host.getByRole('button', { name: 'Fechar tela' }).waitFor({ timeout: 5000 });
    console.log('captura iniciada apos escolher a tela');

    // A tela recebida preenche o quadrado sem faixas pretas, cortes ou distorcao.
    for (const page of [guest, third]) {
      const video = page.locator('.stage-tile video');
      await video.waitFor({ timeout: 10000 });
      const result = await video.evaluate((el) => {
        const tile = el.closest('.stage-tile');
        return {
          fit: getComputedStyle(el).objectFit,
          ratio: Number(getComputedStyle(tile).getPropertyValue('--share-ratio')),
          width: el.videoWidth,
          height: el.videoHeight,
        };
      });
      if (result.fit !== 'cover') throw new Error(`object-fit inesperado: ${result.fit}`);
      if (!Number.isFinite(result.ratio) || result.ratio <= 0) {
        throw new Error(`proporcao do quadrado invalida: ${result.ratio}`);
      }
      // O video falso do teste pode nao entregar frames; quando entrega, a
      // proporcao do quadrado deve acompanhar exatamente a da transmissao.
      if (result.width > 0 && Math.abs(result.ratio - result.width / result.height) > 0.01) {
        throw new Error(`proporcao do quadrado inesperada: ${result.ratio} vs ${result.width / result.height}`);
      }
    }
    console.log('tela recebida preenchendo o quadrado nos dois espectadores');

    await host.getByRole('button', { name: 'Fechar tela' }).click();
    await host.getByRole('button', { name: 'Transmitir' }).waitFor({ timeout: 5000 });
    console.log('captura encerrada');

    for (const context of contexts) await context.close();
  } finally {
    await browser.close();
    staticServer.close();
    wss.close();
    signalServer.close();
  }
  console.log('E2E OK');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
