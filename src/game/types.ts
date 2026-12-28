export type PlayerId = 0 | 1 | 2 | 3;

export type WallOrientation = 'h' | 'v';

export interface Cell {
  row: number;
  col: number;
}

export interface Wall {
  row: number;
  col: number;
  orientation: WallOrientation;
  owner: PlayerId;
}

export type GameAction =
  | { type: 'move'; row: number; col: number }
  | { type: 'wall'; row: number; col: number; orientation: WallOrientation };

export type WinReason = 'goal' | 'resign' | 'timeout' | 'disconnect' | null;

export interface GameState {
  size: number;
  pawns: Cell[];
  wallsLeft: number[];
  walls: Wall[];
  turn: PlayerId;
  winner: PlayerId | null;
  winReason?: WinReason;
  eliminated?: PlayerId[];
  lastAction: (GameAction & { player: PlayerId }) | null;
  moveCount: number;
}

export type GameMode = 'bots' | 'online';

export type AIDifficulty = 'easy' | 'medium' | 'hard';

export interface WallValidationResult {
  valid: boolean;
  reason?: 'no_walls' | 'out_of_bounds' | 'overlap' | 'crossing' | 'blocks_path' | 'not_turn' | 'game_over';
}

export interface PlayerProfile {
  playerId: string;
  name: string;
  avatar: string;
  rating: number;
  piece?: string;
  wallSkin?: string;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  name: string;
  avatar: string;
  rating?: number;
  wins: number;
  losses: number;
  games: number;
}

export interface RoomSeat {
  seat: number;
  playerId: string;
  name: string;
  avatar: string;
  rating?: number;
  connected: boolean;
  reconnectDeadline: number | null;
}

export interface RoomSnapshot {
  code: string;
  kind: 'private' | 'match';
  status: 'waiting' | 'playing' | 'finished';
  hostPlayerId: string;
  maxPlayers: number;
  seats: RoomSeat[];
  state: GameState | null;
  timers: number[];
  serverTime: number;
}

export interface ChatMessage {
  id: string;
  seat: number;
  name: string;
  avatar: string;
  text: string;
  ts: number;
}

export type ServerMessage =
  | { type: 'welcome'; clientId: string }
  | { type: 'profile_synced'; user: { playerId: string; name: string; avatar: string; rating: number; level: string; wins: number; losses: number; games: number; settings: { muted: boolean; showHint: boolean; difficulty: AIDifficulty } } }
  | { type: 'leaderboard'; entries: LeaderboardEntry[] }
  | { type: 'room_update'; yourSeat: number; room: RoomSnapshot }
  | { type: 'game_started'; yourSeat: number; room: RoomSnapshot }
  | { type: 'state_update'; room: RoomSnapshot }
  | { type: 'queued'; position: number }
  | { type: 'queue_cancelled' }
  | { type: 'player_disconnected'; seat: number; name: string; deadline: number; room: RoomSnapshot }
  | { type: 'player_reconnected'; seat: number; name: string; room: RoomSnapshot }
  | { type: 'rematch_requested'; seat: number; name: string }
  | { type: 'chat_message'; id: string; seat: number; name: string; avatar: string; text: string; ts: number }
  | { type: 'chat_cleared' }
  | { type: 'error'; message: string; code?: string };

export type ClientMessage =
  | { type: 'set_profile'; playerId: string; name: string; avatar: string; rating: number }
  | { type: 'get_leaderboard' }
  | { type: 'create_room' }
  | { type: 'join_room'; code: string }
  | { type: 'start_room' }
  | { type: 'quick_match' }
  | { type: 'cancel_queue' }
  | { type: 'action'; action: GameAction }
  | { type: 'resign' }
  | { type: 'chat'; text: string }
  | { type: 'rematch' }
  | { type: 'leave_room' }
  | { type: 'ping' };
