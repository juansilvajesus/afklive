'use strict';

/**
 * Aplica build/icon.ico ao executável já empacotado.
 *
 * O electron-builder usa o rcedit para trocar o ícone do .exe, mas,
 * neste ambiente, a extração do cache winCodeSign falha sem privilégio
 * de administrador (symlinks do macOS no pacote). Este script reaproveita
 * qualquer rcedit já extraído — ou extrai apenas o binário — e aplica o
 * ícone diretamente, sem depender de assinatura/elevação.
 *
 * Uso: node scripts/set-icon.cjs [caminho/do/AFK Live.exe]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ICON = path.join(ROOT, 'build', 'icon.ico');

function findRcedit() {
  if (process.env.AFK_RCEDIT && fs.existsSync(process.env.AFK_RCEDIT)) {
    return process.env.AFK_RCEDIT;
  }

  const local = path.join(ROOT, '.wincodesign', 'rcedit-x64.exe');
  if (fs.existsSync(local)) return local;

  const cacheRoot = path.join(os.homedir(), 'AppData', 'Local', 'electron-builder', 'Cache', 'winCodeSign');
  if (fs.existsSync(cacheRoot)) {
    const cached = fs
      .readdirSync(cacheRoot)
      .map((dir) => path.join(cacheRoot, dir, 'rcedit-x64.exe'))
      .find((file) => fs.existsSync(file));
    if (cached) return cached;
  }
  return null;
}

function extractRcedit() {
  const sevenZip = path.join(
    ROOT,
    'node_modules',
    '7zip-bin',
    'win',
    'x64',
    '7za.exe'
  );
  const cacheRoot = path.join(os.homedir(), 'AppData', 'Local', 'electron-builder', 'Cache', 'winCodeSign');
  const archives = fs
    .readdirSync(cacheRoot)
    .filter((name) => name.endsWith('.7z'))
    .map((name) => path.join(cacheRoot, name));

  if (!fs.existsSync(sevenZip) || archives.length === 0) {
    throw new Error('rcedit indisponível: rode um build uma vez para baixar o winCodeSign.');
  }

  // A extração reporta erro apenas nos symlinks do macOS; o rcedit é extraído.
  spawnSync(sevenZip, ['x', '-y', '-bd', archives[0], '-o.wincodesign'], {
    cwd: ROOT,
    stdio: 'ignore',
  });

  const rcedit = path.join(ROOT, '.wincodesign', 'rcedit-x64.exe');
  if (!fs.existsSync(rcedit)) throw new Error('Falha ao extrair rcedit do cache.');
  return rcedit;
}

function defaultExe() {
  const candidates = [
    path.join('.build-out', 'win-unpacked', 'AFK Live.exe'),
    path.join('dist', 'win-unpacked', 'AFK Live.exe'),
  ];
  return candidates.find((candidate) => fs.existsSync(path.join(ROOT, candidate))) || candidates[0];
}

function main() {
  const exe = path.resolve(ROOT, process.argv[2] || defaultExe());
  if (!fs.existsSync(exe)) throw new Error(`Executável não encontrado: ${exe}`);
  if (!fs.existsSync(ICON)) throw new Error('build/icon.ico não encontrado (rode npm run icon).');

  const rcedit = findRcedit() || extractRcedit();
  const result = spawnSync(rcedit, [exe, '--set-icon', ICON], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (result.status !== 0) throw new Error(`rcedit falhou com status ${result.status}`);

  console.log(`ícone aplicado: ${exe}`);
}

try {
  main();
} catch (err) {
  console.error(err.message || err);
  process.exit(1);
}
