import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { ALLOWED_ORIGINS, PORT, sanitizeAvatar, sanitizeName } from './config.js';
import { LeaderboardStore } from './leaderboard.js';
import { RoomManager } from './rooms.js';

const clients = new Map();
const leaderboard = new LeaderboardStore();

function send(client, payload) {
  if (!client || client.ws.readyState !== 1) return;
  client.ws.send(JSON.stringify(payload));
}

function broadcastAll(payload) {
  const raw = JSON.stringify(payload);
  for (const client of clients.values()) {
    if (client.ws.readyState === 1) client.ws.send(raw);
  }
}

const roomManager = new RoomManager(clients, leaderboard, send, broadcastAll);

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (url === '/health' || url === '/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'blockthem-backend',
        rooms: roomManager.rooms.size,
        queued: roomManager.matchQueue.length,
        clients: clients.size,
        uptimeSeconds: Math.floor(process.uptime()),
      }),
    );
    return;
  }

  if (url === '/leaderboard') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ entries: leaderboard.getSorted() }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

const wss = new WebSocketServer({
  server,
  path: '/ws',
  verifyClient: ({ origin }, done) => {
    if (ALLOWED_ORIGINS.length === 0 || !origin) {
      done(true);
      return;
    }
    const ok = ALLOWED_ORIGINS.includes(origin);
    done(ok, ok ? undefined : 403, ok ? undefined : 'Origin not allowed');
  },
});

wss.on('connection', (ws) => {
  const id = crypto.randomUUID();
  const client = {
    id,
    ws,
    playerId: id,
    name: 'Player',
    avatar: '●',
    roomCode: null,
    seat: null,
    isAlive: true,
  };
  clients.set(id, client);

  send(client, { type: 'welcome', clientId: id });
  send(client, { type: 'leaderboard', entries: leaderboard.getSorted() });

  ws.on('pong', () => {
    client.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      send(client, { type: 'error', message: 'Invalid JSON message.' });
      return;
    }

    switch (msg?.type) {
      case 'ping':
        send(client, { type: 'pong' });
        break;
      case 'set_profile': {
        if (typeof msg.playerId === 'string' && msg.playerId.trim()) {
          client.playerId = msg.playerId.trim().slice(0, 64);
        }
        client.name = sanitizeName(msg.name);
        client.avatar = sanitizeAvatar(msg.avatar);
        const existing = roomManager.findRoomByPlayerId(client.playerId);
        if (existing && existing.room.status === 'playing' && !existing.room.seats[existing.seatIdx].connected) {
          roomManager.attachClientToSeat(existing.room, existing.seatIdx, client);
        }
        break;
      }
      case 'get_leaderboard':
        send(client, { type: 'leaderboard', entries: leaderboard.getSorted() });
        break;
      case 'create_room':
        roomManager.createPrivateRoom(client);
        break;
      case 'join_room':
        roomManager.joinRoom(client, msg.code);
        break;
      case 'start_room':
        roomManager.startRoom(client);
        break;
      case 'quick_match':
        roomManager.quickMatch(client);
        break;
      case 'cancel_queue':
        roomManager.removeFromQueue(client.id);
        send(client, { type: 'queue_cancelled' });
        break;
      case 'action':
        roomManager.handleAction(client, msg.action);
        break;
      case 'resign':
        roomManager.resign(client);
        break;
      case 'chat':
        roomManager.chat(client, msg.text);
        break;
      case 'rematch':
        roomManager.rematch(client);
        break;
      case 'leave_room':
        roomManager.removeFromQueue(client.id);
        roomManager.detachClient(client, false);
        break;
      default:
        send(client, { type: 'error', message: 'Unsupported message type.' });
    }
  });

  const cleanup = () => {
    roomManager.removeFromQueue(client.id);
    roomManager.detachClient(client, true);
    clients.delete(id);
  };

  ws.on('close', cleanup);
  ws.on('error', cleanup);
});

const tickInterval = setInterval(() => roomManager.tick(), 500);

const pingInterval = setInterval(() => {
  for (const client of clients.values()) {
    if (!client.isAlive) {
      client.ws.terminate();
      continue;
    }
    client.isAlive = false;
    client.ws.ping();
  }
}, 30_000);

wss.on('close', () => {
  clearInterval(tickInterval);
  clearInterval(pingInterval);
});

server.listen(PORT, () => {
  console.log(`[blockthem-backend] Listening on http://localhost:${PORT} (ws://localhost:${PORT}/ws)`);
});
