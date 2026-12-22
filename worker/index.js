import { DurableObject } from 'cloudflare:workers';
import { createInitialState, applyAction, eliminatePlayer } from '../backend/src/engine.js';

const TURN_CLOCK_MS = 120_000;
const RECONNECT_WINDOW_MS = 20_000;
const MAX_ROOM_PLAYERS = 4;
const MAX_CHAT_LEN = 200;
const ROOM_TTL_MS = 30 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(existing) {
  for (let attempt = 0; attempt < 24; attempt++) {
    let code = '';
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomUUID().slice(0, 6).toUpperCase();
}

function sanitizeName(name) {
  const clean = String(name || '').trim().slice(0, 20);
  return clean || 'Player';
}

function sanitizeAvatar(avatar) {
  const clean = String(avatar || '').trim().slice(0, 8);
  return clean || '●';
}

export class BlockadeHub extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.rooms = new Map();
    this.matchQueue = [];
    this.clients = new Map();
    this.tickTimer = null;

    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS leaderboard (
          player_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          avatar TEXT NOT NULL,
          rating INTEGER NOT NULL DEFAULT 600,
          wins INTEGER NOT NULL DEFAULT 0,
          losses INTEGER NOT NULL DEFAULT 0,
          games INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL
        )
      `);
      try {
        this.ctx.storage.sql.exec(`ALTER TABLE leaderboard ADD COLUMN rating INTEGER NOT NULL DEFAULT 600`);
      } catch {
        // column already exists
      }
    });
  }

  getSortedLeaderboard() {
    const rows = this.ctx.storage.sql
      .exec(
        `SELECT player_id, name, avatar, rating, wins, losses, games, updated_at
         FROM leaderboard
         WHERE games > 0
         ORDER BY rating DESC, wins DESC, losses ASC, updated_at DESC
         LIMIT 50`,
      )
      .toArray();

    return rows.map((r, i) => ({
      rank: i + 1,
      playerId: r.player_id,
      name: r.name,
      avatar: r.avatar,
      rating: r.rating ?? 600,
      wins: r.wins,
      losses: r.losses,
      games: r.games,
    }));
  }

  recordMatchResult(room) {
    if (!room.state || room.state.winner === null || room.recordedResult) return;
    room.recordedResult = true;
    const winnerSeat = room.state.winner;
    const now = Date.now();

    room.seats.forEach((seat, idx) => {
      if (!seat) return;
      const winInc = idx === winnerSeat ? 1 : 0;
      const lossInc = idx === winnerSeat ? 0 : 1;
      const ratingVal = Number.isFinite(seat.rating) ? Math.round(seat.rating) : 600;
      this.ctx.storage.sql.exec(
        `INSERT INTO leaderboard (player_id, name, avatar, rating, wins, losses, games, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT(player_id) DO UPDATE SET
           name = excluded.name,
           avatar = excluded.avatar,
           rating = excluded.rating,
           wins = leaderboard.wins + excluded.wins,
           losses = leaderboard.losses + excluded.losses,
           games = leaderboard.games + 1,
           updated_at = excluded.updated_at`,
        seat.playerId,
        seat.name,
        seat.avatar,
        ratingVal,
        winInc,
        lossInc,
        now,
      );
    });

    // Destroy ephemeral chat once game finishes
    this.broadcastToRoom(room, { type: 'chat_cleared' });
    this.broadcastLeaderboard();
  }

  broadcastLeaderboard() {
    const payload = JSON.stringify({ type: 'leaderboard', entries: this.getSortedLeaderboard() });
    for (const client of this.clients.values()) {
      try {
        client.ws.send(payload);
      } catch {
        // ignore closed sockets
      }
    }
  }

  send(client, payload) {
    if (!client) return;
    try {
      client.ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed socket
    }
  }

  serializeRoom(room) {
    return {
      code: room.code,
      kind: room.kind,
      status: room.status,
      hostPlayerId: room.hostPlayerId,
      maxPlayers: MAX_ROOM_PLAYERS,
      seats: room.seats.map((s, idx) => ({
        seat: idx,
        playerId: s.playerId,
        name: s.name,
        avatar: s.avatar,
        rating: s.rating ?? 600,
        connected: s.connected,
        reconnectDeadline: s.reconnectDeadline,
      })),
      state: room.state,
      timers: room.timers,
      serverTime: Date.now(),
    };
  }

  broadcastToRoom(room, payload) {
    const raw = JSON.stringify(payload);
    for (const seat of room.seats) {
      const client = seat.clientId ? this.clients.get(seat.clientId) : null;
      if (client) {
        try {
          client.ws.send(raw);
        } catch {
          // ignore
        }
      }
    }
  }

  removeFromQueue(clientId) {
    const idx = this.matchQueue.findIndex((c) => c.id === clientId);
    if (idx !== -1) this.matchQueue.splice(idx, 1);
  }

  findRoomByPlayerId(playerId) {
    for (const room of this.rooms.values()) {
      const seatIdx = room.seats.findIndex((s) => s.playerId === playerId);
      if (seatIdx !== -1 && room.status !== 'finished') {
        return { room, seatIdx };
      }
    }
    return null;
  }

  ensureAlarm() {
    let hasActive = false;
    for (const room of this.rooms.values()) {
      if (room.status === 'playing') {
        hasActive = true;
        break;
      }
    }
    if (hasActive && !this.tickTimer) {
      this.tickTimer = setInterval(() => this.tickRooms(), 500);
    } else if (!hasActive && this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  flushClock(room, now = Date.now()) {
    if (room.status !== 'playing' || !room.state || room.state.winner !== null) return false;
    if (room.lastTickAt === null) {
      room.lastTickAt = now;
      return false;
    }
    const elapsed = now - room.lastTickAt;
    room.lastTickAt = now;
    const turn = room.state.turn;
    room.timers[turn] = Math.max(0, (room.timers[turn] ?? TURN_CLOCK_MS) - elapsed);

    if (room.timers[turn] === 0) {
      room.state = eliminatePlayer(room.state, turn, 'timeout');
      room.updatedAt = now;
      if (room.state.winner !== null) {
        room.status = 'finished';
        this.recordMatchResult(room);
      }
      return true;
    }
    return false;
  }

  tickRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      if (room.status === 'playing' && room.state) {
        let dirty = false;
        if (this.flushClock(room, now)) dirty = true;

        for (let i = 0; i < room.seats.length; i++) {
          const seat = room.seats[i];
          if (!seat.connected && seat.reconnectDeadline !== null && now >= seat.reconnectDeadline) {
            seat.reconnectDeadline = null;
            if (!room.state.eliminated.includes(i) && room.state.winner === null) {
              room.state = eliminatePlayer(room.state, i, 'disconnect');
              room.updatedAt = now;
              dirty = true;
              if (room.state.winner !== null) {
                room.status = 'finished';
                this.recordMatchResult(room);
              }
            }
          }
        }

        if (dirty) {
          this.broadcastToRoom(room, { type: 'state_update', room: this.serializeRoom(room) });
        }
      } else if (now - room.updatedAt > ROOM_TTL_MS && room.seats.every((s) => !s.connected)) {
        this.rooms.delete(code);
      }
    }
    this.ensureAlarm();
  }

  createPrivateRoom(client) {
    this.detachClientFromRoom(client, false);
    this.removeFromQueue(client.id);

    const code = generateRoomCode(this.rooms);
    const room = {
      code,
      kind: 'private',
      status: 'waiting',
      hostPlayerId: client.playerId,
      seats: [
        {
          playerId: client.playerId,
          name: client.name,
          avatar: client.avatar,
          rating: client.rating ?? 600,
          clientId: client.id,
          connected: true,
          reconnectDeadline: null,
        },
      ],
      state: null,
      timers: [],
      lastTickAt: null,
      rematchVotes: new Set(),
      recordedResult: false,
      updatedAt: Date.now(),
    };

    this.rooms.set(code, room);
    client.roomCode = code;
    client.seat = 0;

    this.send(client, { type: 'room_update', yourSeat: 0, room: this.serializeRoom(room) });
  }

  attachClientToSeat(room, seatIdx, client) {
    const seat = room.seats[seatIdx];
    seat.clientId = client.id;
    seat.name = client.name;
    seat.avatar = client.avatar;
    const wasDisconnected = !seat.connected || seat.reconnectDeadline !== null;
    seat.connected = true;
    seat.reconnectDeadline = null;
    client.roomCode = room.code;
    client.seat = seatIdx;
    room.updatedAt = Date.now();

    this.send(client, { type: 'room_update', yourSeat: seatIdx, room: this.serializeRoom(room) });

    if (wasDisconnected && room.status === 'playing') {
      this.broadcastToRoom(room, {
        type: 'player_reconnected',
        seat: seatIdx,
        name: seat.name,
        room: this.serializeRoom(room),
      });
    }
  }

  joinRoomByCode(client, rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) {
      this.send(client, { type: 'error', message: 'Enter a valid room code.', code: 'INVALID_CODE' });
      return;
    }

    const room = this.rooms.get(code);
    if (!room) {
      this.send(client, { type: 'error', message: `Room "${code}" not found.`, code: 'ROOM_NOT_FOUND' });
      return;
    }

    const existingIdx = room.seats.findIndex((s) => s.playerId === client.playerId);
    if (existingIdx !== -1) {
      this.attachClientToSeat(room, existingIdx, client);
      return;
    }

    if (room.seats.length >= MAX_ROOM_PLAYERS) {
      this.send(client, { type: 'error', message: 'Room full', code: 'ROOM_FULL' });
      return;
    }

    if (room.status === 'playing') {
      this.send(client, { type: 'error', message: 'Game already started', code: 'GAME_STARTED' });
      return;
    }

    this.detachClientFromRoom(client, false);
    this.removeFromQueue(client.id);

    const seatIdx = room.seats.length;
    room.seats.push({
      playerId: client.playerId,
      name: client.name,
      avatar: client.avatar,
      clientId: client.id,
      connected: true,
      reconnectDeadline: null,
    });
    room.updatedAt = Date.now();
    client.roomCode = code;
    client.seat = seatIdx;

    room.seats.forEach((s, idx) => {
      const c = s.clientId ? this.clients.get(s.clientId) : null;
      if (c) {
        this.send(c, { type: 'room_update', yourSeat: idx, room: this.serializeRoom(room) });
      }
    });
  }

  startRoomGame(client) {
    if (!client.roomCode) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || room.status !== 'waiting') return;
    if (room.hostPlayerId !== client.playerId) {
      this.send(client, { type: 'error', message: 'Only the host can start the game.' });
      return;
    }
    if (room.seats.length < 2) {
      this.send(client, { type: 'error', message: 'Need at least 2 players to start.' });
      return;
    }

    room.status = 'playing';
    room.state = createInitialState(room.seats.length);
    room.timers = Array(room.seats.length).fill(TURN_CLOCK_MS);
    room.lastTickAt = Date.now();
    room.rematchVotes.clear();
    room.recordedResult = false;
    room.updatedAt = Date.now();

    room.seats.forEach((s, idx) => {
      const c = s.clientId ? this.clients.get(s.clientId) : null;
      if (c) {
        this.send(c, { type: 'game_started', yourSeat: idx, room: this.serializeRoom(room) });
      }
    });

    this.ensureAlarm();
  }

  handleQuickMatch(client) {
    this.detachClientFromRoom(client, false);
    this.removeFromQueue(client.id);

    const otherIdx = this.matchQueue.findIndex((c) => c.playerId !== client.playerId && this.clients.has(c.id));
    if (otherIdx !== -1) {
      const waiting = this.matchQueue.splice(otherIdx, 1)[0];
      const code = generateRoomCode(this.rooms);
      const firstIsWaiting = (crypto.getRandomValues(new Uint8Array(1))[0] & 1) === 0;
      const p0 = firstIsWaiting ? waiting : client;
      const p1 = firstIsWaiting ? client : waiting;

      const room = {
        code,
        kind: 'match',
        status: 'playing',
        hostPlayerId: p0.playerId,
        seats: [
          {
            playerId: p0.playerId,
            name: p0.name,
            avatar: p0.avatar,
            rating: p0.rating ?? 600,
            clientId: p0.id,
            connected: true,
            reconnectDeadline: null,
          },
          {
            playerId: p1.playerId,
            name: p1.name,
            avatar: p1.avatar,
            rating: p1.rating ?? 600,
            clientId: p1.id,
            connected: true,
            reconnectDeadline: null,
          },
        ],
        state: createInitialState(2),
        timers: [TURN_CLOCK_MS, TURN_CLOCK_MS],
        lastTickAt: Date.now(),
        rematchVotes: new Set(),
        recordedResult: false,
        updatedAt: Date.now(),
      };

      this.rooms.set(code, room);
      p0.roomCode = code;
      p0.seat = 0;
      p1.roomCode = code;
      p1.seat = 1;

      this.send(p0, { type: 'game_started', yourSeat: 0, room: this.serializeRoom(room) });
      this.send(p1, { type: 'game_started', yourSeat: 1, room: this.serializeRoom(room) });
      this.ensureAlarm();
      return;
    }

    this.matchQueue.push(client);
    this.send(client, { type: 'queued', position: this.matchQueue.length });
  }

  handleAction(client, action) {
    if (!client.roomCode || client.seat === null) {
      this.send(client, { type: 'error', message: 'Not in a room.' });
      return;
    }
    const room = this.rooms.get(client.roomCode);
    if (!room || room.status !== 'playing' || !room.state) {
      this.send(client, { type: 'error', message: 'Game is not active.' });
      return;
    }

    if (this.flushClock(room)) {
      this.broadcastToRoom(room, { type: 'state_update', room: this.serializeRoom(room) });
      return;
    }

    const result = applyAction(room.state, action, client.seat);
    if (!result.ok) {
      this.send(client, { type: 'error', message: result.reason, code: 'ILLEGAL_ACTION' });
      return;
    }

    room.state = result.state;
    room.lastTickAt = Date.now();
    room.updatedAt = Date.now();

    if (room.state.winner !== null) {
      room.status = 'finished';
      this.recordMatchResult(room);
    }

    this.broadcastToRoom(room, { type: 'state_update', room: this.serializeRoom(room) });
    this.ensureAlarm();
  }

  handleResign(client) {
    if (!client.roomCode || client.seat === null) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || room.status !== 'playing' || !room.state) return;

    room.state = eliminatePlayer(room.state, client.seat, 'resign');
    room.lastTickAt = Date.now();
    room.updatedAt = Date.now();
    if (room.state.winner !== null) {
      room.status = 'finished';
      this.recordMatchResult(room);
    }

    this.broadcastToRoom(room, { type: 'state_update', room: this.serializeRoom(room) });
    this.ensureAlarm();
  }

  handleChat(client, rawText) {
    if (!client.roomCode || client.seat === null) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || room.status === 'finished') return;
    const text = String(rawText || '').trim().slice(0, MAX_CHAT_LEN);
    if (!text) return;
    const seat = room.seats[client.seat];
    if (!seat) return;

    this.broadcastToRoom(room, {
      type: 'chat_message',
      id: crypto.randomUUID(),
      seat: client.seat,
      name: seat.name,
      avatar: seat.avatar,
      text,
      ts: Date.now(),
    });
  }

  handleRematch(client) {
    if (!client.roomCode || client.seat === null) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || room.status !== 'finished') return;

    const connectedSeats = room.seats.filter((s) => s.connected);
    if (connectedSeats.length < 2) {
      this.send(client, { type: 'error', message: 'Not enough players connected.' });
      return;
    }

    room.rematchVotes.add(client.seat);
    if (room.rematchVotes.size >= connectedSeats.length) {
      room.rematchVotes.clear();
      if (room.seats.length >= 2) {
        const first = room.seats.shift();
        room.seats.push(first);
      }
      room.status = 'playing';
      room.state = createInitialState(room.seats.length);
      room.timers = Array(room.seats.length).fill(TURN_CLOCK_MS);
      room.lastTickAt = Date.now();
      room.recordedResult = false;
      room.updatedAt = Date.now();

      room.seats.forEach((s, idx) => {
        const c = s.clientId ? this.clients.get(s.clientId) : null;
        if (c) {
          c.seat = idx;
          this.send(c, { type: 'game_started', yourSeat: idx, room: this.serializeRoom(room) });
        }
      });
      this.ensureAlarm();
    } else {
      this.broadcastToRoom(room, {
        type: 'rematch_requested',
        seat: client.seat,
        name: room.seats[client.seat]?.name || 'Player',
      });
    }
  }

  detachClientFromRoom(client, isDisconnect) {
    if (!client.roomCode) return;
    const room = this.rooms.get(client.roomCode);
    const seatIdx = client.seat;
    client.roomCode = null;
    client.seat = null;
    if (!room || seatIdx === null || !room.seats[seatIdx]) return;

    const seat = room.seats[seatIdx];
    if (seat.clientId !== client.id) return;

    if (room.status === 'waiting') {
      room.seats.splice(seatIdx, 1);
      if (room.seats.length === 0) {
        this.rooms.delete(room.code);
        return;
      }
      if (room.hostPlayerId === client.playerId) {
        room.hostPlayerId = room.seats[0].playerId;
      }
      room.seats.forEach((s, idx) => {
        const c = s.clientId ? this.clients.get(s.clientId) : null;
        if (c) {
          c.seat = idx;
          this.send(c, { type: 'room_update', yourSeat: idx, room: this.serializeRoom(room) });
        }
      });
      return;
    }

    if (room.status === 'playing') {
      seat.connected = false;
      seat.clientId = null;
      seat.reconnectDeadline = Date.now() + RECONNECT_WINDOW_MS;
      room.updatedAt = Date.now();
      this.broadcastToRoom(room, {
        type: 'player_disconnected',
        seat: seatIdx,
        name: seat.name,
        deadline: seat.reconnectDeadline,
        room: this.serializeRoom(room),
      });
      this.ensureAlarm();
      return;
    }

    seat.connected = false;
    seat.clientId = null;
    if (isDisconnect && room.seats.every((s) => !s.connected)) {
      this.rooms.delete(room.code);
    }
  }

  async fetch(request) {
    const url = new URL(request.url);

    if (url.pathname === '/health') {
      return Response.json(
        {
          ok: true,
          service: 'blockade-cloudflare',
          rooms: this.rooms.size,
          queued: this.matchQueue.length,
          clients: this.clients.size,
        },
        { headers: { 'Access-Control-Allow-Origin': '*' } },
      );
    }

    if (url.pathname === '/leaderboard') {
      return Response.json(
        { entries: this.getSortedLeaderboard() },
        { headers: { 'Access-Control-Allow-Origin': '*' } },
      );
    }

    if (url.pathname === '/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [clientWs, serverWs] = Object.values(pair);
      serverWs.accept();

      const id = crypto.randomUUID();
      const client = {
        id,
        ws: serverWs,
        playerId: id,
        name: 'Player',
        avatar: '🦊',
        rating: 600,
        roomCode: null,
        seat: null,
      };
      this.clients.set(id, client);

      this.send(client, { type: 'welcome', clientId: id });
      this.send(client, { type: 'leaderboard', entries: this.getSortedLeaderboard() });

      serverWs.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          this.send(client, { type: 'error', message: 'Invalid JSON message.' });
          return;
        }

        switch (msg?.type) {
          case 'ping':
            this.send(client, { type: 'pong' });
            break;
          case 'set_profile': {
            if (typeof msg.playerId === 'string' && msg.playerId.trim()) {
              client.playerId = msg.playerId.trim().slice(0, 64);
            }
            client.name = sanitizeName(msg.name);
            client.avatar = sanitizeAvatar(msg.avatar);
            if (typeof msg.rating === 'number' && Number.isFinite(msg.rating)) {
              client.rating = Math.max(100, Math.round(msg.rating));
            }
            const existing = this.findRoomByPlayerId(client.playerId);
            if (existing && existing.room.status === 'playing' && !existing.room.seats[existing.seatIdx].connected) {
              this.attachClientToSeat(existing.room, existing.seatIdx, client);
            }
            break;
          }
          case 'get_leaderboard':
            this.send(client, { type: 'leaderboard', entries: this.getSortedLeaderboard() });
            break;
          case 'create_room':
            this.createPrivateRoom(client);
            break;
          case 'join_room':
            this.joinRoomByCode(client, msg.code);
            break;
          case 'start_room':
            this.startRoomGame(client);
            break;
          case 'quick_match':
            this.handleQuickMatch(client);
            break;
          case 'cancel_queue':
            this.removeFromQueue(client.id);
            this.send(client, { type: 'queue_cancelled' });
            break;
          case 'action':
            this.handleAction(client, msg.action);
            break;
          case 'resign':
            this.handleResign(client);
            break;
          case 'chat':
            this.handleChat(client, msg.text);
            break;
          case 'rematch':
            this.handleRematch(client);
            break;
          case 'leave_room':
            this.removeFromQueue(client.id);
            this.detachClientFromRoom(client, false);
            break;
          default:
            this.send(client, { type: 'error', message: 'Unsupported message type.' });
        }
      });

      const cleanup = () => {
        this.removeFromQueue(client.id);
        this.detachClientFromRoom(client, true);
        this.clients.delete(id);
      };

      serverWs.addEventListener('close', cleanup);
      serverWs.addEventListener('error', cleanup);

      return new Response(null, { status: 101, webSocket: clientWs });
    }

    return new Response('Not found', { status: 404 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws' || url.pathname === '/health' || url.pathname === '/leaderboard') {
      const stub = env.BLOCKADE_HUB.getByName('global');
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
