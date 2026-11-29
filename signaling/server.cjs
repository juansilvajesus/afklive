'use strict';

/**
 * Servidor de sinalizacao do AFK Live.
 *
 * Nao transporta midia: apenas apresenta os participantes e repassa
 * ofertas/respostas/candidatos ICE entre os dois pares da mesma sala.
 * A midia trafega diretamente entre os computadores via WebRTC.
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.AFK_SIGNAL_PORT || process.env.PORT || 3001);
const ROOM_TTL_MS = 2 * 60 * 60 * 1000; // 2 horas sem atividade (ping renova)
const REJOIN_GRACE_MS = 60 * 1000; // tempo para retomar apos perder a sinalizacao
const SWEEP_MS = 30 * 1000;
const CODE_LENGTH = 8;
const MAX_NAME_LENGTH = 24;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem I, O, 0 e 1
const UPDATE_DIR = path.resolve(process.env.AFK_UPDATE_DIR || path.join(__dirname, '..', 'updates'));
const UPDATE_MIME = {
  '.yml': 'text/yaml; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.blockmap': 'application/json; charset=utf-8',
  '.exe': 'application/octet-stream',
};

/** @type {Map<string, any>} */
const rooms = new Map();
/** @type {Map<WebSocket, {peerId: string, code: string}>} */
const connections = new Map();

function generateCode() {
  const bytes = crypto.randomBytes(CODE_LENGTH * 2);
  let code = '';
  for (let i = 0; i < bytes.length && code.length < CODE_LENGTH; i += 1) {
    // Rejeicao amostragem para evitar viés de modulo.
    const limit = 256 - (256 % ALPHABET.length);
    if (bytes[i] >= limit) continue;
    code += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

function normalizeCode(input) {
  return String(input || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function sanitizeName(input) {
  const value = String(input || '')
    .replace(/[\r\n\t]/g, ' ')
    .trim()
    .slice(0, MAX_NAME_LENGTH);
  return value || 'Participante';
}

function send(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function sendError(ws, code, message) {
  send(ws, { type: 'error', code, message });
}

function touch(room) {
  room.lastActivity = Date.now();
  room.expiresAt = room.lastActivity + ROOM_TTL_MS;
}

function roomView(room) {
  return {
    code: room.code,
    expiresAt: room.expiresAt,
    participants: [...room.participants.values()].map((p) => ({ peerId: p.peerId, name: p.name })),
  };
}

function dropParticipant(room, peerId, reason = 'peer-left') {
  const participant = room.participants.get(peerId);
  if (participant?.disconnectTimer) clearTimeout(participant.disconnectTimer);
  room.participants.delete(peerId);
  for (const other of room.participants.values()) {
    if (other.connected) send(other.ws, { type: reason, peerId, name: participant.name });
  }
  if (room.participants.size === 0) {
    rooms.delete(room.code);
    console.log(`[sala] ${room.code} encerrada (vazia)`);
  } else {
    touch(room);
  }
}

function removeParticipant(ws, reason = 'peer-left') {
  const entry = connections.get(ws);
  if (!entry) return;
  connections.delete(ws);

  const room = rooms.get(entry.code);
  if (!room) return;

  const participant = room.participants.get(entry.peerId);
  if (!participant || participant.ws !== ws) return;
  dropParticipant(room, entry.peerId, reason);
}

// Uma queda de sinalizacao nao encerra a sala: guardamos o participante
// por alguns segundos para permitir reconexao com o token recebido.
function markDisconnected(ws) {
  const entry = connections.get(ws);
  if (!entry) return;
  connections.delete(ws);

  const room = rooms.get(entry.code);
  if (!room) return;
  const participant = room.participants.get(entry.peerId);
  if (!participant || participant.ws !== ws) return;

  participant.connected = false;
  for (const other of room.participants.values()) {
    if (other.connected && other.peerId !== entry.peerId) {
      send(other.ws, { type: 'peer-disconnected', peerId: entry.peerId, name: participant.name });
    }
  }
  participant.disconnectTimer = setTimeout(() => {
    const current = rooms.get(entry.code);
    if (current && current.participants.get(entry.peerId) === participant) {
      dropParticipant(current, entry.peerId, 'peer-left');
    }
  }, REJOIN_GRACE_MS);
  participant.disconnectTimer.unref();
}

function createRoom(ws, rawName) {
  // Uma conexao so participa de uma sala por vez.
  removeParticipant(ws, 'peer-left');

  let code = generateCode();
  while (rooms.has(code)) code = generateCode();

  const peerId = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const room = {
    code,
    createdAt: now,
    lastActivity: now,
    expiresAt: now + ROOM_TTL_MS,
    participants: new Map(),
  };
  room.participants.set(peerId, {
    peerId,
    ws,
    name: sanitizeName(rawName),
    role: 'host',
    token,
    joinedAt: now,
    connected: true,
  });
  rooms.set(code, room);
  connections.set(ws, { peerId, code });

  send(ws, {
    type: 'created',
    code,
    peerId,
    resumeToken: token,
    name: room.participants.get(peerId).name,
    room: roomView(room),
  });
  console.log(`[sala] ${code} criada`);
}

function joinRoom(ws, rawCode, rawName) {
  const code = normalizeCode(rawCode);
  if (code.length !== CODE_LENGTH) {
    sendError(ws, 'INVALID_CODE', 'Código inválido. Use os 8 caracteres do convite.');
    return;
  }
  const fullCode = `${code.slice(0, 4)}-${code.slice(4)}`;

  // O app cria uma sala ao abrir. Se o usuario optar por entrar em outra,
  // abandonamos a sala automaticamente gerada antes de ingressar.
  if (connections.get(ws)) removeParticipant(ws);

  const room = rooms.get(fullCode);
  if (!room || room.expiresAt <= Date.now()) {
    if (room) rooms.delete(fullCode);
    sendError(ws, 'ROOM_NOT_FOUND', 'Código inexistente ou expirado. Peça um novo convite.');
    return;
  }
  // Sem limite de participantes: cada par adiciona sua propria conexao P2P.
  const peerId = crypto.randomUUID();
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  room.participants.set(peerId, {
    peerId,
    ws,
    name: sanitizeName(rawName),
    role: 'guest',
    token,
    joinedAt: now,
    connected: true,
  });
  connections.set(ws, { peerId, code: fullCode });
  touch(room);

  const peers = [...room.participants.values()]
    .filter((p) => p.peerId !== peerId)
    .map((p) => ({ peerId: p.peerId, name: p.name }));

  send(ws, {
    type: 'joined',
    code: fullCode,
    peerId,
    resumeToken: token,
    name: room.participants.get(peerId).name,
    peers,
    room: roomView(room),
  });
  for (const peer of room.participants.values()) {
    if (peer.ws !== ws && peer.connected) {
      send(peer.ws, { type: 'peer-joined', peerId, name: room.participants.get(peerId).name });
    }
  }
  console.log(`[sala] ${fullCode} -> ${peerId} entrou`);
}

function rejoinRoom(ws, rawCode, peerId, token, rawName) {
  const code = normalizeCode(rawCode);
  const fullCode = `${code.slice(0, 4)}-${code.slice(4)}`;
  const room = rooms.get(fullCode);
  const participant = room && room.participants.get(peerId);

  if (!participant || participant.token !== token || participant.ws === ws) {
    sendError(ws, 'REJOIN_FAILED', 'Não foi possível retomar a chamada.')
    return;
  }

  // Desvincula a conexao antiga (se ainda existir) sem remover o participante.
  connections.delete(participant.ws);
  if (participant.disconnectTimer) clearTimeout(participant.disconnectTimer);
  participant.disconnectTimer = null;
  participant.ws = ws;
  participant.connected = true;
  participant.name = sanitizeName(rawName || participant.name);
  connections.set(ws, { peerId, code: fullCode });
  touch(room);

  const peers = [...room.participants.values()]
    .filter((p) => p.peerId !== peerId)
    .map((p) => ({ peerId: p.peerId, name: p.name }));
  send(ws, {
    type: 'rejoined',
    code: fullCode,
    peerId,
    name: participant.name,
    peers,
    room: roomView(room),
  });
  for (const peer of room.participants.values()) {
    if (peer.peerId !== peerId && peer.connected) {
      send(peer.ws, { type: 'peer-rejoined', peerId, name: participant.name });
    }
  }
  console.log(`[sala] ${fullCode} -> ${peerId} reconectado`);
}

function relaySignal(ws, data) {
  const entry = connections.get(ws);
  if (!entry) {
    sendError(ws, 'NOT_IN_ROOM', 'Você não está em uma chamada.');
    return;
  }
  const room = rooms.get(entry.code);
  if (!room) return;
  const target = room.participants.get(data && data.to);
  if (!target || target.peerId === entry.peerId) return;
  touch(room);
  send(target.ws, {
    type: 'signal',
    from: entry.peerId,
    data: data.data,
  });
}

function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    sendError(ws, 'BAD_JSON', 'Mensagem inválida.');
    return;
  }
  if (!msg || typeof msg.type !== 'string') return;

  switch (msg.type) {
    case 'create':
      createRoom(ws, msg.name);
      break;
    case 'join':
      joinRoom(ws, msg.code, msg.name);
      break;
    case 'rejoin':
      rejoinRoom(ws, msg.code, msg.peerId, msg.token, msg.name);
      break;
    case 'signal':
      relaySignal(ws, msg);
      break;
    case 'leave':
      removeParticipant(ws, 'peer-left');
      break;
    case 'ping': {
      // O keepalive do app precisa renovar a sala: sem isso, uma chamada
      // ativa expirava após o TTL mesmo com os dois participantes conectados.
      const entry = connections.get(ws);
      const room = entry && rooms.get(entry.code);
      if (room) touch(room);
      send(ws, { type: 'pong', at: msg.at, expiresAt: room?.expiresAt });
      break;
    }
    default:
      sendError(ws, 'UNKNOWN_MESSAGE', `Mensagem desconhecida: ${msg.type}`);
  }
}

// Distribui o instalador e o latest.yml usados pelo electron-updater.
// O app descobre este endpoint a partir da URL de sinalizacao configurada.
function serveUpdate(req, res, pathname) {
  if (!pathname.startsWith('/updates/')) return false;

  let rel;
  try {
    rel = decodeURIComponent(pathname.slice('/updates/'.length));
  } catch {
    res.writeHead(400).end('Bad request');
    return true;
  }

  const root = UPDATE_DIR + path.sep;
  const filePath = path.resolve(UPDATE_DIR, rel);
  if (!filePath.startsWith(root) || !path.extname(filePath)) {
    res.writeHead(403).end('Forbidden');
    return true;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404).end('Not found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': UPDATE_MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
  return true;
}

function createServer() {
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = new URL(req.url, 'http://localhost').pathname;
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    if (serveUpdate(req, res, pathname)) return;
    if (pathname === '/health' || pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({ ok: true, rooms: rooms.size, clients: connections.size }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  const wss = new WebSocketServer({ server, maxPayload: 256 * 1024 });

  wss.on('connection', (ws) => {
    connections.set(ws, null);
    ws.on('message', (raw) => {
      try {
        handleMessage(ws, raw);
      } catch (err) {
        console.error('[signal] erro ao processar mensagem:', err);
        sendError(ws, 'INTERNAL', 'Erro interno no servidor de sinalização.');
      }
    });
    ws.on('close', () => markDisconnected(ws));
    ws.on('error', () => markDisconnected(ws));
  });

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) {
      if (room.expiresAt <= now || room.participants.size === 0) {
        for (const p of room.participants.values()) {
          if (p.disconnectTimer) clearTimeout(p.disconnectTimer);
          send(p.ws, { type: 'room-closed', reason: room.expiresAt <= now ? 'expired' : 'empty' });
          connections.delete(p.ws);
        }
        rooms.delete(code);
        console.log(`[sala] ${code} removida pela limpeza automática`);
      }
    }
  }, SWEEP_MS);
  sweep.unref();

  return new Promise((resolve) => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[signal] AFK Live sinalização em ws://0.0.0.0:${PORT}`);
      if (fs.existsSync(path.join(UPDATE_DIR, 'latest.yml'))) {
        console.log(`[update] instalador disponível em /updates/ (${UPDATE_DIR})`);
      }
      resolve({ server, wss, port: PORT });
    });
  });
}

if (require.main === module) {
  createServer().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { createServer, generateCode, normalizeCode };
