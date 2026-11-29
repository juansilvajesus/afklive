'use strict';

/**
 * Gera build/icon.ico (multi-resolução) e build/icon.png a partir do SVG da marca.
 * Usa o Chromium/Edge já instalado via playwright-core, sem dependências extras.
 */

const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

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

function makeIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  let offset = header.length + images.length * 16;
  const entries = images.map((image) => {
    const entry = Buffer.alloc(16);
    const dimension = image.size === 256 ? 0 : image.size;
    entry[0] = dimension;
    entry[1] = dimension;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bits por pixel
    entry.writeUInt32LE(image.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += image.data.length;
    return entry;
  });

  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

(async () => {
  const svg = fs.readFileSync(path.join(BUILD, 'icon.svg'), 'utf8');
  const browser = await chromium.launch({
    executablePath: browserPath(),
    headless: true,
    args: ['--no-sandbox'],
  });

  try {
    const page = await browser.newPage();
    const rendered = await page.evaluate(
      async ({ svg, sizes }) => {
        const image = new Image();
        image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
        await image.decode();

        const result = {};
        for (const size of [...sizes, 512]) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, 0, 0, size, size);
          result[size] = canvas.toDataURL('image/png').split(',')[1];
        }
        return result;
      },
      { svg, sizes: SIZES }
    );

    fs.writeFileSync(path.join(BUILD, 'icon.png'), Buffer.from(rendered['512'], 'base64'));
    fs.writeFileSync(
      path.join(BUILD, 'icon.ico'),
      makeIco(SIZES.map((size) => ({ size, data: Buffer.from(rendered[size], 'base64') })))
    );
    console.log('icone gerado: build/icon.ico e build/icon.png');
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
