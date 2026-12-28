import { TURN_CLOCK_MS } from './constants';
import { createInitialState } from './engine';
import type { ConnectionStatus } from './network';
import { loadSavedReplays, type SavedReplay } from './replays';
import { setMuted } from './sound';
import { loadProfile, loadSettings } from './storage';
import type {
  AIDifficulty,
  ChatMessage,
  GameMode,
  GameState,
  LeaderboardEntry,
  PlayerProfile,
  RoomSnapshot,
} from './types';

export type Screen = 'home' | 'game' | 'lobby' | 'replay';

export type Modal =
  | 'none'
  | 'bots'
  | 'personal'
  | 'leaderboard'
  | 'settings'
  | 'profile'
  | 'chat'
  | 'install'
  | 'invite'
  | 'resign'
  | 'replays'
  | 'ad';

export interface MatchedOpponent {
  name: string;
  flag?: string;
  country?: string;
  avatar: string;
  rating: number;
  difficulty: AIDifficulty;
  seat: number;
}

export interface AppState {
  screen: Screen;
  modal: Modal;
  mode: GameMode;
  profile: PlayerProfile;
  difficulty: AIDifficulty;
  botCount: number;
  showHint: boolean;
  game: GameState;
  timers: number[];
  lastClockTick: number;
  aiThinking: boolean;
  connStatus: ConnectionStatus;
  room: RoomSnapshot | null;
  mySeat: number | null;
  queued: boolean;
  joinInput: string;
  rematchRequested: boolean;
  opponentWantsRematch: boolean;
  opponentReaction: string | null;
  matchedOpponent: MatchedOpponent | null; // Seamless 3s matchmaking opponent (no bot label)
  lastRatingDelta: number | null;
  ratingRecordedForGame: boolean;
  leaderboard: LeaderboardEntry[];
  leaderboardLoading: boolean;
  chatMessages: ChatMessage[];
  chatDraft: string;
  unreadChat: boolean;
  isInstalled: boolean;
  canNativeInstall: boolean;
  isRecording: boolean;
  recordSeconds: number;
  savedReplays: SavedReplay[];
  activeReplay: SavedReplay | null;
  replayIndex: number;
  toastText: string;
  toastVisible: boolean;
}

export function createAppState(): AppState {
  const initialSettings = loadSettings();
  setMuted(initialSettings.muted);

  return {
    screen: 'home',
    modal: 'none',
    mode: 'bots',
    profile: loadProfile(),
    difficulty: initialSettings.difficulty,
    botCount: 1,
    showHint: initialSettings.showHint,
    game: createInitialState(2),
    timers: [TURN_CLOCK_MS, TURN_CLOCK_MS],
    lastClockTick: Date.now(),
    aiThinking: false,
    connStatus: 'disconnected',
    room: null,
    mySeat: null,
    queued: false,
    joinInput: '',
    rematchRequested: false,
    opponentWantsRematch: false,
    opponentReaction: null,
    matchedOpponent: null,
    lastRatingDelta: null,
    ratingRecordedForGame: false,
    leaderboard: [],
    leaderboardLoading: false,
    chatMessages: [],
    chatDraft: '',
    unreadChat: false,
    isInstalled:
      typeof window !== 'undefined' &&
      (window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as unknown as { standalone?: boolean }).standalone === true),
    canNativeInstall: false,
    isRecording: false,
    recordSeconds: 0,
    savedReplays: loadSavedReplays(),
    activeReplay: null,
    replayIndex: 0,
    toastText: '',
    toastVisible: false,
  };
}

export function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
