import crypto from 'node:crypto';
import {
  MAX_CHAT_LEN,
  MAX_ROOM_PLAYERS,
  RECONNECT_WINDOW_MS,
  ROOM_TTL_MS,
  TURN_CLOCK_MS,
  generateRoomCode,
} from './config.js';
import { applyAction, createInitialState, eliminatePlayer } from './engine.js';

export class RoomManager {
  constructor(clients, leaderboard, send, broadcastAll) {
    this.clients = clients;
    this.leaderboard = leaderboard;
    this.send = send;
    this.broadcastAll = broadcastAll;
    this.rooms = new Map();
    this.matchQueue = [];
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
      if (client && client.ws.readyState === 1) {
        client.ws.send(raw);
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

  finalizeMatch(room) {
    room.status = 'finished';
    if (this.leaderboard.recordMatch(room)) {
      this.broadcastToRoom(room, { type: 'chat_cleared' });
      this.broadcastAll({ type: 'leaderboard', entries: this.leaderboard.getSorted() });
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
      if (room.state.winner !== null) this.finalizeMatch(room);
      return true;
    }
    return false;
  }

  tick() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      if (room.status === 'playing' && room.state) {
        let dirty = this.flushClock(room, now);

        for (let i = 0; i < room.seats.length; i++) {
          const seat = room.seats[i];
          if (!seat.connected && seat.reconnectDeadline !== null && now >= seat.reconnectDeadline) {
            seat.reconnectDeadline = null;
            if (!room.state.eliminated.includes(i) && room.state.winner === null) {
              room.state = eliminatePlayer(room.state, i, 'disconnect');
              room.updatedAt = now;
              dirty = true;
              if (room.state.winner !== null) this.finalizeMatch(room);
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

  createPrivateRoom(client) {
    this.detachClient(client, false);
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

  joinRoom(client, rawCode) {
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

    this.detachClient(client, false);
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
      if (c) this.send(c, { type: 'room_update', yourSeat: idx, room: this.serializeRoom(room) });
    });
  }

  startRoom(client) {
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
      if (c) this.send(c, { type: 'game_started', yourSeat: idx, room: this.serializeRoom(room) });
    });
  }

  quickMatch(client) {
    this.detachClient(client, false);
    this.removeFromQueue(client.id);

    while (this.matchQueue.length > 0 && this.matchQueue[0].ws.readyState !== 1) {
      this.matchQueue.shift();
    }

    const otherIdx = this.matchQueue.findIndex((c) => c.playerId !== client.playerId);
    if (otherIdx !== -1) {
      const waiting = this.matchQueue.splice(otherIdx, 1)[0];
      const code = generateRoomCode(this.rooms);
      const firstIsWaiting = crypto.randomInt(0, 2) === 0;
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
            clientId: p0.id,
            connected: true,
            reconnectDeadline: null,
          },
          {
            playerId: p1.playerId,
            name: p1.name,
            avatar: p1.avatar,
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

    if (room.state.winner !== null) this.finalizeMatch(room);
    this.broadcastToRoom(room, { type: 'state_update', room: this.serializeRoom(room) });
  }

  resign(client) {
    if (!client.roomCode || client.seat === null) return;
    const room = this.rooms.get(client.roomCode);
    if (!room || room.status !== 'playing' || !room.state) return;

    room.state = eliminatePlayer(room.state, client.seat, 'resign');
    room.lastTickAt = Date.now();
    room.updatedAt = Date.now();
    if (room.state.winner !== null) this.finalizeMatch(room);
    this.broadcastToRoom(room, { type: 'state_update', room: this.serializeRoom(room) });
  }

  chat(client, rawText) {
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

  rematch(client) {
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
    } else {
      this.broadcastToRoom(room, {
        type: 'rematch_requested',
        seat: client.seat,
        name: room.seats[client.seat]?.name || 'Player',
      });
    }
  }

  detachClient(client, isDisconnect) {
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
      return;
    }

    seat.connected = false;
    seat.clientId = null;
    if (isDisconnect && room.seats.every((s) => !s.connected)) {
      this.rooms.delete(room.code);
    }
  }
}
