import { DurableObject } from 'cloudflare:workers';
import { createInitialState, applyAction, eliminatePlayer } from '../backend/src/engine.js';

const TURN_CLOCK_MS = 120_000;
const RECONNECT_WINDOW_MS = 20_000;
const MAX_ROOM_PLAYERS = 4;
const MAX_CHAT_LEN = 200;
const WAITING_ROOM_TTL_MS = 2 * 60 * 1000; // destroy unstarted/inactive room after 2 min
const IDLE_SOCKET_TTL_MS = 2 * 60 * 1000;  // close idle socket not in a game after 2 min
const ROOM_EXTRA_BUFFER_MS = 60_000;       // +1 min buffer on top of (turnClock * playerCount)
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
  return clean || '🦊';
}

function sanitizeDifficulty(diff) {
  return diff === 'easy' || diff === 'hard' ? diff : 'medium';
}

function getLevelLabel(rating) {
  if (rating < 350) return 'Noob';
  if (rating < 550) return 'Easy';
  if (rating < 800) return 'Medium';
  if (rating < 1100) return 'Hard';
  if (rating < 1400) return 'Expert';
  return 'Legendary';
}

function computeElo(playerRating, opponentRating, won, kFactor = 32) {
  const expected = 1 / (1 + Math.pow(10, (opponentRating - playerRating) / 400));
  const rawDelta = Math.round(kFactor * ((won ? 1 : 0) - expected));
  const delta = won ? Math.max(8, rawDelta) : Math.min(-8, rawDelta);
  const newRating = Math.max(100, playerRating + delta);
  return { newRating, delta: newRating - playerRating };
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export class BlockthemHub extends DurableObject {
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
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS users (
          player_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          avatar TEXT NOT NULL,
          rating INTEGER NOT NULL DEFAULT 600,
          wins INTEGER NOT NULL DEFAULT 0,
          losses INTEGER NOT NULL DEFAULT 0,
          games INTEGER NOT NULL DEFAULT 0,
          sound_muted INTEGER NOT NULL DEFAULT 0,
          show_hint INTEGER NOT NULL DEFAULT 0,
          difficulty TEXT NOT NULL DEFAULT 'medium',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        )
      `);
    });
  }

  formatUserRow(row) {
    const rating = row.rating ?? 600;
    return {
      playerId: row.player_id,
      name: row.name,
      avatar: row.avatar,
      rating,
      level: getLevelLabel(rating),
      wins: row.wins ?? 0,
      losses: row.losses ?? 0,
      games: row.games ?? 0,
      settings: {
        muted: Boolean(row.sound_muted),
        showHint: Boolean(row.show_hint),
        difficulty: sanitizeDifficulty(row.difficulty),
      },
      updatedAt: row.updated_at,
    };
  }

  getOrCreateUser(playerId, fallbackName, fallbackAvatar) {
    const cleanId = String(playerId || '').trim().slice(0, 64);
    if (!cleanId) return null;

    const existing = this.ctx.storage.sql
      .exec(`SELECT * FROM users WHERE player_id = ?`, cleanId)
      .toArray()[0];
    if (existing) return this.formatUserRow(existing);

    const now = Date.now();
    const defaultName = sanitizeName(fallbackName || `Player ${Math.floor(100 + Math.random() * 900)}`);
    const defaultAvatar = sanitizeAvatar(fallbackAvatar || '🦊');
    this.ctx.storage.sql.exec(
      `INSERT INTO users (player_id, name, avatar, rating, wins, losses, games, sound_muted, show_hint, difficulty, created_at, updated_at)
       VALUES (?, ?, ?, 600, 0, 0, 0, 0, 0, 'medium', ?, ?)`,
      cleanId,
      defaultName,
      defaultAvatar,
      now,
      now,
    );
    const created = this.ctx.storage.sql
      .exec(`SELECT * FROM users WHERE player_id = ?`, cleanId)
      .toArray()[0];
    return this.formatUserRow(created);
  }

  updateUser(playerId, patch = {}) {
    const user = this.getOrCreateUser(playerId, patch.name, patch.avatar);
    if (!user) return null;

    const name = patch.name !== undefined ? sanitizeName(patch.name) : user.name;
    const avatar = patch.avatar !== undefined ? sanitizeAvatar(patch.avatar) : user.avatar;
    const muted = patch.muted !== undefined ? (patch.muted ? 1 : 0) : (user.settings.muted ? 1 : 0);
    const showHint = patch.showHint !== undefined ? (patch.showHint ? 1 : 0) : (user.settings.showHint ? 1 : 0);
    const difficulty =
      patch.difficulty !== undefined ? sanitizeDifficulty(patch.difficulty) : user.settings.difficulty;
    const now = Date.now();

    this.ctx.storage.sql.exec(
      `UPDATE users
       SET name = ?, avatar = ?, sound_muted = ?, show_hint = ?, difficulty = ?, updated_at = ?
       WHERE player_id = ?`,
      name,
      avatar,
      muted,
      showHint,
      difficulty,
      now,
      user.playerId,
    );

    const updated = this.ctx.storage.sql
      .exec(`SELECT * FROM users WHERE player_id = ?`, user.playerId)
      .toArray()[0];
    return this.formatUserRow(updated);
  }

  applyMatchResultForUser(playerId, opponentRating, won, updateRating = true) {
    const user = this.getOrCreateUser(playerId);
    if (!user) return null;
    const safeOpp = Number.isFinite(opponentRating) ? Math.max(100, Math.round(opponentRating)) : user.rating;
    const { newRating, delta } = updateRating
      ? computeElo(user.rating, safeOpp, Boolean(won))
      : { newRating: user.rating, delta: 0 };
    const now = Date.now();

    this.ctx.storage.sql.exec(
      `UPDATE users
       SET rating = ?, wins = wins + ?, losses = losses + ?, games = games + 1, updated_at = ?
       WHERE player_id = ?`,
      newRating,
      won ? 1 : 0,
      won ? 0 : 1,
      now,
      user.playerId,
    );

    const updated = this.ctx.storage.sql
      .exec(`SELECT * FROM users WHERE player_id = ?`, user.playerId)
      .toArray()[0];
    const formatted = this.formatUserRow(updated);
    this.broadcastLeaderboard();
    return { user: formatted, delta, leaderboard: this.getSortedLeaderboard() };
  }

  getSortedLeaderboard() {
    const rows = this.ctx.storage.sql
      .exec(
        `SELECT player_id, name, avatar, rating, wins, losses, games, updated_at
         FROM users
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
      level: getLevelLabel(r.rating ?? 600),
      wins: r.wins,
      losses: r.losses,
      games: r.games,
    }));
  }

  recordMatchResult(room) {
    if (!room.state || room.state.winner === null || room.recordedResult) return;
    room.recordedResult = true;
    const winnerSeat = room.state.winner;
    const winnerRating = room.seats[winnerSeat]?.rating ?? 600;

    room.seats.forEach((seat, idx) => {
      if (!seat) return;
      const won = idx === winnerSeat;
      const oppRating = won
        ? (room.seats.find((_, j) => j !== idx)?.rating ?? 600)
        : winnerRating;
      const result = this.applyMatchResultForUser(seat.playerId, oppRating, won);
      if (result) {
        seat.rating = result.user.rating;
      }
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
    const needsTick = this.rooms.size > 0 || this.clients.size > 0;
    if (needsTick && !this.tickTimer) {
      this.tickTimer = setInterval(() => this.tickRooms(), 1000);
    } else if (!needsTick && this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  destroyRoomAndSockets(room, reason = 'game_ended') {
    if (!room || !this.rooms.has(room.code)) return;
    this.rooms.delete(room.code);
    for (const seat of room.seats) {
      const client = seat.clientId ? this.clients.get(seat.clientId) : null;
      if (client) {
        client.roomCode = null;
        client.seat = null;
        this.clients.delete(client.id);
        try {
          client.ws.close(1000, reason);
        } catch {
          // already closed
        }
      }
      seat.clientId = null;
      seat.connected = false;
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
    for (const [, room] of [...this.rooms.entries()]) {
      if (room.status === 'playing' && room.state) {
        let dirty = false;
        if (this.flushClock(room, now)) dirty = true;

        // Hard maximum room lifetime: (timePerPlayer * playerCount) + 1 minute extra
        if (room.expiresAt && now >= room.expiresAt && room.state.winner === null) {
          room.state = eliminatePlayer(room.state, room.state.turn, 'timeout');
          room.state.winReason = 'timeout';
          room.status = 'finished';
          room.updatedAt = now;
          this.recordMatchResult(room);
          dirty = true;
        }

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

        // Destroy room & close sockets as soon as game finishes
        if (room.status === 'finished' || room.state.winner !== null) {
          this.destroyRoomAndSockets(room, 'game_ended');
        }
      } else if (room.status === 'waiting') {
        // Destroy inactive/unstarted room after 2 minutes
        if (now - room.updatedAt > WAITING_ROOM_TTL_MS) {
          this.broadcastToRoom(room, {
            type: 'error',
            message: 'Room closed due to inactivity.',
            code: 'ROOM_EXPIRED',
          });
          this.destroyRoomAndSockets(room, 'inactive');
        }
      } else {
        this.destroyRoomAndSockets(room, 'game_ended');
      }
    }

    // Close idle standalone sockets not in any room
    for (const [id, client] of [...this.clients.entries()]) {
      if (!client.roomCode && now - (client.lastActiveAt ?? now) > IDLE_SOCKET_TTL_MS) {
        this.removeFromQueue(id);
        this.clients.delete(id);
        try {
          client.ws.close(1000, 'idle');
        } catch {
          // ignore
        }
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
    room.expiresAt = Date.now() + TURN_CLOCK_MS * room.seats.length + ROOM_EXTRA_BUFFER_MS;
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
        expiresAt: Date.now() + TURN_CLOCK_MS * 2 + ROOM_EXTRA_BUFFER_MS,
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
    if (room.status === 'finished') {
      this.destroyRoomAndSockets(room, 'game_ended');
    }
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
    if (room.status === 'finished') {
      this.destroyRoomAndSockets(room, 'resign');
    }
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

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/health') {
      return Response.json(
        {
          ok: true,
          service: 'blockthem-cloudflare',
          rooms: this.rooms.size,
          queued: this.matchQueue.length,
          clients: this.clients.size,
        },
        { headers: CORS_HEADERS },
      );
    }

    if (url.pathname === '/leaderboard') {
      return Response.json(
        { entries: this.getSortedLeaderboard() },
        { headers: CORS_HEADERS },
      );
    }

    if (url.pathname === '/api/user' && request.method === 'GET') {
      const id = url.searchParams.get('id');
      if (!id) {
        return Response.json({ error: 'Missing id' }, { status: 400, headers: CORS_HEADERS });
      }
      const user = this.getOrCreateUser(id);
      return Response.json({ user }, { headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/user' && request.method === 'POST') {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: 'Invalid JSON' }, { status: 400, headers: CORS_HEADERS });
      }
      if (!body.playerId) {
        return Response.json({ error: 'Missing playerId' }, { status: 400, headers: CORS_HEADERS });
      }
      const user = this.updateUser(body.playerId, body);
      return Response.json({ user }, { headers: CORS_HEADERS });
    }

    if (url.pathname === '/api/match-result' && request.method === 'POST') {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: 'Invalid JSON' }, { status: 400, headers: CORS_HEADERS });
      }
      if (!body.playerId) {
        return Response.json({ error: 'Missing playerId' }, { status: 400, headers: CORS_HEADERS });
      }
      const result = this.applyMatchResultForUser(
        body.playerId,
        body.opponentRating,
        Boolean(body.won),
        body.updateRating !== false,
      );
      return Response.json(result, { headers: CORS_HEADERS });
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
        lastActiveAt: Date.now(),
      };
      this.clients.set(id, client);
      this.ensureAlarm();

      this.send(client, { type: 'welcome', clientId: id });
      this.send(client, { type: 'leaderboard', entries: this.getSortedLeaderboard() });

      serverWs.addEventListener('message', (event) => {
        client.lastActiveAt = Date.now();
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
            const user = this.updateUser(client.playerId, {
              name: msg.name,
              avatar: msg.avatar,
            });
            if (user) {
              client.name = user.name;
              client.avatar = user.avatar;
              client.rating = user.rating;
              this.send(client, { type: 'profile_synced', user });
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
    if (
      url.pathname === '/ws' ||
      url.pathname === '/health' ||
      url.pathname === '/leaderboard' ||
      url.pathname.startsWith('/api/')
    ) {
      const stub = env.BLOCKTHEM_HUB.getByName('global');
      return stub.fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
};
