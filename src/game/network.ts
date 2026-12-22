import type { ClientMessage, GameAction, PlayerProfile, ServerMessage } from './types';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export class OnlineClient {
  private ws: WebSocket | null = null;
  private url: string;
  private status: ConnectionStatus = 'disconnected';
  private onMessage: (msg: ServerMessage) => void;
  private onStatus: (status: ConnectionStatus) => void;
  private pending: ClientMessage[] = [];
  private pingTimer: number | null = null;
  private profile: PlayerProfile | null = null;

  constructor(
    onMessage: (msg: ServerMessage) => void,
    onStatus: (status: ConnectionStatus) => void,
  ) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.url = this.resolveUrl();
  }

  private resolveUrl(): string {
    const envUrl = import.meta.env.VITE_WS_URL as string | undefined;
    if (envUrl && envUrl.trim()) {
      return envUrl.trim();
    }
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  setProfile(profile: PlayerProfile): void {
    this.profile = profile;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({
        type: 'set_profile',
        playerId: profile.playerId,
        name: profile.name,
        avatar: profile.avatar,
        rating: profile.rating,
      });
    }
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  private setStatus(status: ConnectionStatus): void {
    this.status = status;
    this.onStatus(status);
  }

  connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
      return new Promise((resolve, reject) => {
        const ws = this.ws!;
        ws.addEventListener('open', () => resolve(), { once: true });
        ws.addEventListener('error', () => reject(new Error('Connection failed')), { once: true });
      });
    }

    this.setStatus('connecting');

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      const onOpen = () => {
        this.setStatus('connected');
        this.startPing();
        if (this.profile) {
          this.sendRaw({
            type: 'set_profile',
            playerId: this.profile.playerId,
            name: this.profile.name,
            avatar: this.profile.avatar,
            rating: this.profile.rating,
          });
        }
        while (this.pending.length > 0) {
          const msg = this.pending.shift();
          if (msg) this.sendRaw(msg);
        }
        resolve();
      };

      const onError = () => {
        this.stopPing();
        if (this.status !== 'connected') {
          this.setStatus('disconnected');
          reject(new Error('Could not connect to game server.'));
        }
      };

      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onError, { once: true });

      ws.addEventListener('message', (event) => {
        try {
          const data = JSON.parse(String(event.data)) as ServerMessage | { type: 'pong' };
          if (data.type === 'pong') return;
          this.onMessage(data);
        } catch {
          // Ignore malformed payloads
        }
      });

      ws.addEventListener('close', () => {
        this.stopPing();
        this.ws = null;
        this.setStatus('disconnected');
      });
    });
  }

  private startPing(): void {
    this.stopPing();
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.sendRaw({ type: 'ping' });
      }
    }, 25_000);
  }

  private stopPing(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private sendRaw(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw(msg);
    } else {
      this.pending.push(msg);
      this.connect().catch(() => {});
    }
  }

  getLeaderboard(): void {
    this.send({ type: 'get_leaderboard' });
  }

  createRoom(): void {
    this.send({ type: 'create_room' });
  }

  joinRoom(code: string): void {
    this.send({ type: 'join_room', code: code.trim().toUpperCase() });
  }

  startRoom(): void {
    this.send({ type: 'start_room' });
  }

  quickMatch(): void {
    this.send({ type: 'quick_match' });
  }

  cancelQueue(): void {
    this.send({ type: 'cancel_queue' });
  }

  sendAction(action: GameAction): void {
    this.send({ type: 'action', action });
  }

  resign(): void {
    this.send({ type: 'resign' });
  }

  sendChat(text: string): void {
    this.send({ type: 'chat', text: text.slice(0, 200) });
  }

  requestRematch(): void {
    this.send({ type: 'rematch' });
  }

  leaveRoom(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({ type: 'leave_room' });
    }
  }
}
