import Peer, { type DataConnection } from 'peerjs';
import { TURN_CLOCK_MS } from './constants';
import { applyAction, createInitialState, eliminatePlayer } from './engine';
import type {
  GameAction,
  GameState,
  PlayerId,
  PlayerProfile,
  RoomSnapshot,
  ServerMessage,
} from './types';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOM_PLAYERS = 4;
const MAX_CHAT_LEN = 200;

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

let cachedIceServers: RTCIceServer[] | null = null;

function getStaticTurnServers(): RTCIceServer[] {
  const url = (import.meta.env.VITE_TURN_URL as string | undefined)?.trim();
  const username = (import.meta.env.VITE_TURN_USERNAME as string | undefined)?.trim();
  const credential = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)?.trim();
  if (!url || !username || !credential) return [];
  const urls = url
    .split(',')
    .map((u) => u.trim())
    .filter(Boolean);
  if (urls.length === 0) return [];
  return [{ urls, username, credential }];
}

async function resolvePeerConfig(): Promise<{ config: RTCConfiguration }> {
  if (cachedIceServers) {
    return { config: { iceServers: cachedIceServers } };
  }

  const staticTurn = getStaticTurnServers();
  if (staticTurn.length > 0) {
    cachedIceServers = [...DEFAULT_STUN_SERVERS, ...staticTurn];
    return { config: { iceServers: cachedIceServers } };
  }

  const meteredApiUrl = (import.meta.env.VITE_METERED_TURN_API_URL as string | undefined)?.trim();
  if (meteredApiUrl) {
    try {
      const controller = new AbortController();
      const t = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(meteredApiUrl, { signal: controller.signal });
      window.clearTimeout(t);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && data.length > 0) {
          cachedIceServers = [...DEFAULT_STUN_SERVERS, ...(data as RTCIceServer[])];
          return { config: { iceServers: cachedIceServers } };
        }
      }
    } catch {
      // Fallback to STUN only if TURN API is temporarily unreachable
    }
  }

  return { config: { iceServers: DEFAULT_STUN_SERVERS } };
}

function generateCode(): string {
  let code = '';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

function peerIdForCode(code: string): string {
  return `blockthem-room-${code.trim().toUpperCase()}`;
}

interface HostSeat {
  seat: number;
  playerId: string;
  name: string;
  avatar: string;
  rating: number;
  connected: boolean;
  conn: DataConnection | null;
}

type P2PWireMsg =
  | { type: 'hello'; profile: PlayerProfile }
  | { type: 'action'; action: GameAction }
  | { type: 'resign' }
  | { type: 'chat'; text: string }
  | { type: 'leave' };

/**
 * WebRTC Peer-to-Peer fallback for Personal Rooms (2–4 players).
 * Used automatically whenever the Cloudflare WebSocket backend is unavailable.
 * Zero SQLite, zero Durable Object quota usage.
 */
export class P2PRoomClient {
  private peer: Peer | null = null;
  private isHost = false;
  private roomCode: string | null = null;
  private profile: PlayerProfile | null = null;
  private onMessage: (msg: ServerMessage) => void;

  // Host state
  private seats: HostSeat[] = [];
  private status: 'waiting' | 'playing' | 'finished' = 'waiting';
  private gameState: GameState | null = null;
  private timers: number[] = [];
  private lastTickAt: number | null = null;
  private tickTimer: number | null = null;

  // Guest state
  private hostConn: DataConnection | null = null;
  private visibilityHandler: (() => void) | null = null;
  private intentionallyClosed = false;

  constructor(onMessage: (msg: ServerMessage) => void) {
    this.onMessage = onMessage;
  }

  setProfile(profile: PlayerProfile): void {
    this.profile = profile;
  }

  private bindKeepAlive(peer: Peer): void {
    this.unbindKeepAlive();
    const tryReconnect = () => {
      if (this.intentionallyClosed || !this.peer || this.peer.destroyed) return;
      if (this.peer.disconnected) {
        try {
          this.peer.reconnect();
        } catch {
          // ignore transient reconnect error
        }
      }
    };
    peer.on('disconnected', () => {
      if (!this.intentionallyClosed) {
        window.setTimeout(tryReconnect, 500);
      }
    });
    this.visibilityHandler = () => {
      if (document.visibilityState === 'visible') {
        tryReconnect();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  private unbindKeepAlive(): void {
    if (this.visibilityHandler) {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
  }

  private cleanup(): void {
    this.intentionallyClosed = true;
    this.unbindKeepAlive();
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.hostConn?.close();
    this.hostConn = null;
    for (const s of this.seats) {
      s.conn?.close();
    }
    this.seats = [];
    this.peer?.destroy();
    this.peer = null;
    this.isHost = false;
    this.roomCode = null;
    this.status = 'waiting';
    this.gameState = null;
    this.timers = [];
    this.lastTickAt = null;
  }

  leaveRoom(): void {
    if (!this.isHost && this.hostConn?.open) {
      this.hostConn.send({ type: 'leave' } satisfies P2PWireMsg);
    }
    this.cleanup();
  }

  private serializeRoom(): RoomSnapshot {
    return {
      code: this.roomCode || '',
      kind: 'private',
      status: this.status,
      hostPlayerId: this.seats[0]?.playerId || '',
      maxPlayers: MAX_ROOM_PLAYERS,
      seats: this.seats.map((s) => ({
        seat: s.seat,
        playerId: s.playerId,
        name: s.name,
        avatar: s.avatar,
        rating: s.rating,
        connected: s.connected,
        reconnectDeadline: null,
      })),
      state: this.gameState,
      timers: [...this.timers],
      serverTime: Date.now(),
    };
  }

  private emitToSeat(seat: HostSeat, msg: ServerMessage): void {
    if (seat.seat === 0) {
      this.onMessage(msg);
    } else if (seat.conn?.open) {
      seat.conn.send(msg);
    }
  }

  private broadcast(msg: ServerMessage): void {
    for (const s of this.seats) {
      this.emitToSeat(s, msg);
    }
  }

  async createRoom(): Promise<string> {
    this.cleanup();
    const profile = this.profile;
    if (!profile) throw new Error('Missing profile');

    const peerConfig = await resolvePeerConfig();
    const code = generateCode();
    this.isHost = true;
    this.roomCode = code;
    this.status = 'waiting';
    this.seats = [
      {
        seat: 0,
        playerId: profile.playerId,
        name: profile.name,
        avatar: profile.avatar,
        rating: profile.rating,
        connected: true,
        conn: null,
      },
    ];

    return new Promise((resolve, reject) => {
      this.intentionallyClosed = false;
      const peer = new Peer(peerIdForCode(code), peerConfig);
      this.peer = peer;
      this.bindKeepAlive(peer);

      const timeout = window.setTimeout(() => {
        if (!peer.open) {
          this.cleanup();
          reject(new Error('Could not open P2P room'));
        }
      }, 15000);

      peer.on('open', () => {
        window.clearTimeout(timeout);
        this.onMessage({
          type: 'room_update',
          yourSeat: 0,
          room: this.serializeRoom(),
        });
        resolve(code);
      });

      peer.on('connection', (conn) => this.handleIncomingGuest(conn));

      peer.on('error', (err) => {
        window.clearTimeout(timeout);
        const type = (err as { type?: string }).type || '';
        // Ignore transient signaling errors once room is already open so switching apps never kills it
        if (peer.open && (type === 'network' || type === 'disconnected' || type === 'server-error')) {
          return;
        }
        this.onMessage({ type: 'error', message: err.message || 'P2P connection error' });
        if (!peer.open) {
          this.cleanup();
          reject(err);
        }
      });
    });
  }

  private handleIncomingGuest(conn: DataConnection): void {
    let assignedSeat: number | null = null;

    conn.on('data', (raw) => {
      const msg = raw as P2PWireMsg;
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'hello') {
        if (this.seats.length >= MAX_ROOM_PLAYERS) {
          conn.send({ type: 'error', message: 'Room full', code: 'ROOM_FULL' } satisfies ServerMessage);
          setTimeout(() => conn.close(), 150);
          return;
        }
        if (this.status !== 'waiting') {
          conn.send({ type: 'error', message: 'Game already started', code: 'GAME_STARTED' } satisfies ServerMessage);
          setTimeout(() => conn.close(), 150);
          return;
        }

        assignedSeat = this.seats.length;
        this.seats.push({
          seat: assignedSeat,
          playerId: msg.profile.playerId,
          name: msg.profile.name,
          avatar: msg.profile.avatar,
          rating: msg.profile.rating,
          connected: true,
          conn,
        });

        const room = this.serializeRoom();
        for (const s of this.seats) {
          this.emitToSeat(s, { type: 'room_update', yourSeat: s.seat, room });
        }
        return;
      }

      if (assignedSeat === null) return;

      if (msg.type === 'action') {
        this.hostApplyAction(assignedSeat as PlayerId, msg.action);
      } else if (msg.type === 'resign') {
        this.hostResign(assignedSeat as PlayerId);
      } else if (msg.type === 'chat') {
        this.hostChat(assignedSeat, msg.text);
      } else if (msg.type === 'leave') {
        this.handleGuestDisconnect(assignedSeat);
      }
    });

    conn.on('close', () => {
      if (assignedSeat !== null) {
        this.handleGuestDisconnect(assignedSeat);
      }
    });
  }

  private handleGuestDisconnect(seatIdx: number): void {
    const seat = this.seats.find((s) => s.seat === seatIdx);
    if (!seat || !seat.connected) return;

    if (this.status === 'waiting') {
      this.seats = this.seats.filter((s) => s.seat !== seatIdx);
      this.seats.forEach((s, idx) => {
        s.seat = idx;
      });
      const room = this.serializeRoom();
      for (const s of this.seats) {
        this.emitToSeat(s, { type: 'room_update', yourSeat: s.seat, room });
      }
      return;
    }

    if (this.status === 'playing' && this.gameState && this.gameState.winner === null) {
      seat.connected = false;
      seat.conn = null;
      this.gameState = eliminatePlayer(this.gameState, seatIdx as PlayerId, 'disconnect');
      if (this.gameState.winner !== null) {
        this.finishGame();
      }
      this.broadcast({ type: 'state_update', room: this.serializeRoom() });
    }
  }

  startRoom(): void {
    if (!this.isHost || this.status !== 'waiting') return;
    if (this.seats.length < 2) {
      this.onMessage({ type: 'error', message: 'Need at least 2 players to start.' });
      return;
    }

    this.status = 'playing';
    this.gameState = createInitialState(this.seats.length);
    this.timers = Array(this.seats.length).fill(TURN_CLOCK_MS);
    this.lastTickAt = Date.now();

    const room = this.serializeRoom();
    for (const s of this.seats) {
      this.emitToSeat(s, { type: 'game_started', yourSeat: s.seat, room });
    }

    if (this.tickTimer !== null) window.clearInterval(this.tickTimer);
    this.tickTimer = window.setInterval(() => this.hostTick(), 500);
  }

  private hostTick(): void {
    if (!this.isHost || this.status !== 'playing' || !this.gameState || this.gameState.winner !== null) {
      if (this.tickTimer !== null) {
        window.clearInterval(this.tickTimer);
        this.tickTimer = null;
      }
      return;
    }
    const now = Date.now();
    const elapsed = this.lastTickAt ? now - this.lastTickAt : 0;
    this.lastTickAt = now;
    const turn = this.gameState.turn;
    this.timers[turn] = Math.max(0, (this.timers[turn] ?? TURN_CLOCK_MS) - elapsed);

    if (this.timers[turn] === 0) {
      this.gameState = eliminatePlayer(this.gameState, turn, 'timeout');
      if (this.gameState.winner !== null) this.finishGame();
      this.broadcast({ type: 'state_update', room: this.serializeRoom() });
    }
  }

  private finishGame(): void {
    this.status = 'finished';
    if (this.tickTimer !== null) {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this.broadcast({ type: 'chat_cleared' });
  }

  private hostApplyAction(seat: PlayerId, action: GameAction): void {
    if (!this.gameState || this.status !== 'playing') return;
    this.hostTick();
    if (!this.gameState || this.gameState.winner !== null) return;

    const result = applyAction(this.gameState, action, seat);
    if (!result.ok) {
      const target = this.seats[seat];
      if (target) this.emitToSeat(target, { type: 'error', message: result.reason });
      return;
    }

    this.gameState = result.state;
    this.lastTickAt = Date.now();
    if (this.gameState.winner !== null) this.finishGame();
    this.broadcast({ type: 'state_update', room: this.serializeRoom() });
  }

  private hostResign(seat: PlayerId): void {
    if (!this.gameState || this.status !== 'playing') return;
    this.gameState = eliminatePlayer(this.gameState, seat, 'resign');
    this.lastTickAt = Date.now();
    if (this.gameState.winner !== null) this.finishGame();
    this.broadcast({ type: 'state_update', room: this.serializeRoom() });
  }

  private hostChat(seatIdx: number, rawText: string): void {
    if (this.status === 'finished') return;
    const text = String(rawText || '').trim().slice(0, MAX_CHAT_LEN);
    const seat = this.seats[seatIdx];
    if (!text || !seat) return;
    this.broadcast({
      type: 'chat_message',
      id: `${Date.now()}_${Math.random()}`,
      seat: seatIdx,
      name: seat.name,
      avatar: seat.avatar,
      text,
      ts: Date.now(),
    });
  }

  async joinRoom(rawCode: string): Promise<void> {
    this.cleanup();
    const profile = this.profile;
    const code = rawCode.trim().toUpperCase();
    if (!profile || !code) throw new Error('Invalid room code');

    const peerConfig = await resolvePeerConfig();
    this.isHost = false;
    this.roomCode = code;

    return new Promise((resolve, reject) => {
      this.intentionallyClosed = false;
      const peer = new Peer(peerConfig);
      this.peer = peer;
      this.bindKeepAlive(peer);

      const deadline = Date.now() + 20_000;
      let retryTimer: number | null = null;
      let settled = false;

      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        if (retryTimer !== null) window.clearTimeout(retryTimer);
        this.cleanup();
        reject(err);
      };

      const attemptConnect = () => {
        if (settled || this.intentionallyClosed || !this.peer || this.peer.destroyed) return;
        if (Date.now() > deadline) {
          fail(new Error('Timed out — host must keep room open'));
          return;
        }
        const conn = peer.connect(peerIdForCode(code), { reliable: true });
        this.hostConn = conn;

        conn.on('open', () => {
          if (settled) return;
          settled = true;
          if (retryTimer !== null) window.clearTimeout(retryTimer);
          conn.send({ type: 'hello', profile } satisfies P2PWireMsg);
          resolve();
        });

        conn.on('data', (raw) => {
          this.onMessage(raw as ServerMessage);
        });

        conn.on('close', () => {
          if (settled) {
            this.onMessage({ type: 'error', message: 'Host left the room' });
          }
        });

        conn.on('error', () => {
          if (!settled && Date.now() + 1500 < deadline) {
            retryTimer = window.setTimeout(attemptConnect, 1500);
          } else if (!settled) {
            fail(new Error('Timed out — host must keep room open'));
          }
        });
      };

      peer.on('open', attemptConnect);

      peer.on('error', (err) => {
        const type = (err as { type?: string }).type || '';
        if (type === 'peer-unavailable' && !settled && Date.now() + 1500 < deadline) {
          retryTimer = window.setTimeout(attemptConnect, 1500);
          return;
        }
        if (!settled) {
          fail(err instanceof Error ? err : new Error('Room not found'));
        }
      });
    });
  }

  sendAction(action: GameAction): void {
    if (this.isHost) {
      this.hostApplyAction(0, action);
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'action', action } satisfies P2PWireMsg);
    }
  }

  resign(): void {
    if (this.isHost) {
      this.hostResign(0);
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'resign' } satisfies P2PWireMsg);
    }
  }

  sendChat(text: string): void {
    if (this.isHost) {
      this.hostChat(0, text);
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'chat', text: text.slice(0, MAX_CHAT_LEN) } satisfies P2PWireMsg);
    }
  }
}
