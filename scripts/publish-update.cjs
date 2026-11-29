'use strict';

/**
 * Publica o build gerado em release/ na pasta updates/, servida pelo
 * servidor de sinalização em /updates/. O electron-updater lê latest.yml
 * e baixa o instalador referenciado nesse arquivo.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const RELEASE = path.join(ROOT, 'release');
const UPDATES = path.join(ROOT, 'updates');

function fail(message) {
  console.error(message);
  process.exit(1);
}

function main() {
  if (!fs.existsSync(RELEASE)) fail('Pasta release/ não encontrada. Rode npm run dist:win primeiro.');

  const yamlPath = fs.readdirSync(RELEASE).find((name) => /^latest.*\.ya?ml$/i.test(name));
  if (!yamlPath) fail('latest.yml não encontrado em release/. Verifique a configuração "publish" do electron-builder.');

  const yaml = fs.readFileSync(path.join(RELEASE, yamlPath), 'utf8');
  const version = /^version:\s*['"]?([^\s'"]+)/m.exec(yaml)?.[1] || 'desconhecida';
  const referenced = [...yaml.matchAll(/^\s*(?:path|url):\s*['"]?([^\s'"]+)/gm)].map(
    (match) => match[1]
  );

  const installers = fs
    .readdirSync(RELEASE)
    .filter((name) => /^AFK-Live-Setup-.*\.exe$/i.test(name));
  const files = [...new Set([yamlPath, ...referenced, ...installers])];

  for (const name of files) {
    const source = path.join(RELEASE, name);
    if (!fs.existsSync(source)) fail(`Arquivo referenciado no latest.yml não existe: ${name}`);
  }

  fs.mkdirSync(UPDATES, { recursive: true });
  for (const name of fs.readdirSync(UPDATES)) {
    if (/\.(exe|blockmap|ya?ml|json)$/i.test(name)) {
      fs.rmSync(path.join(UPDATES, name), { force: true });
    }
  }

  for (const name of files) {
    fs.copyFileSync(path.join(RELEASE, name), path.join(UPDATES, name));
  }

  fs.writeFileSync(
    path.join(UPDATES, 'manifest.json'),
    `${JSON.stringify({ version, file: installers[0] || referenced[0] || null, publishedAt: new Date().toISOString() }, null, 2)}\n`
  );

  console.log(`update publicado: v${version}`);
  console.log(`arquivos em ${UPDATES}: ${files.join(', ')}`);
  console.log('o servidor de sinalização já serve /updates/ — reinicie-o se ele estava sem a pasta.');
}

main();
