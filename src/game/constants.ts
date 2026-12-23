import { BOARD_SIZE } from './engine';

// SVG layout geometry
export const CELL = 52;
export const GAP = 10;
export const PAD = 14;
export const STEP = CELL + GAP;
export const BOARD_PX = PAD * 2 + BOARD_SIZE * CELL + (BOARD_SIZE - 1) * GAP;

// Gameplay & chat limits
export const TURN_CLOCK_MS = 120_000; // 2 minutes per player
export const MAX_CHAT_LEN = 200;

export const QUICK_CHATS = [
  'Good luck! 🍀',
  'Nice wall! 🔥',
  'Well played! 👏',
  'Oops! 😅',
  'Hurry up! ⏱️',
  'Rematch? 🎮',
] as const;

export const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐯', '🐨', '🐧', '🦋', '🐲', '🦉'] as const;

export interface PawnPieceOption {
  id: string;
  label: string;
  icon: string;
}

export const PAWN_PIECES: PawnPieceOption[] = [
  { id: 'disc', label: 'Classic', icon: '' },
  { id: 'crown', label: 'Crown', icon: '👑' },
  { id: 'knight', label: 'Knight', icon: '♞' },
  { id: 'rocket', label: 'Rocket', icon: '🚀' },
  { id: 'gem', label: 'Gem', icon: '💎' },
  { id: 'bolt', label: 'Bolt', icon: '⚡' },
  { id: 'shield', label: 'Shield', icon: '🛡️' },
  { id: 'star', label: 'Star', icon: '⭐' },
  { id: 'flame', label: 'Flame', icon: '🔥' },
  { id: 'skull', label: 'Skull', icon: '💀' },
  { id: 'alien', label: 'Alien', icon: '👾' },
  { id: 'dart', label: 'Target', icon: '🎯' },
];

export function getPawnPieceIcon(pieceId?: string): string {
  if (!pieceId || pieceId === 'disc') return '';
  return PAWN_PIECES.find((p) => p.id === pieceId)?.icon ?? '';
}

export const AVATAR_BG: Record<string, string> = {
  '🦊': '#FFE3CC',
  '🐼': '#E9ECF2',
  '🐸': '#D8F5DC',
  '🦁': '#FFF0C2',
  '🐙': '#F5DCFF',
  '🦄': '#FFE0F0',
  '🐯': '#FFE4BD',
  '🐨': '#E2EAF0',
  '🐧': '#D9F1FF',
  '🦋': '#E0E8FF',
  '🐲': '#D3F7E4',
  '🦉': '#F0E3D1',
};

// Candy-warm player palette tokens
export const PLAYER_COLORS = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)'] as const;
export const PLAYER_LIGHTS = ['var(--p1-light)', 'var(--p2-light)', 'var(--p3-light)', 'var(--p4-light)'] as const;
export const PLAYER_SOFTS = ['var(--p1-soft)', 'var(--p2-soft)', 'var(--p3-soft)', 'var(--p4-soft)'] as const;

export const FINISH_TILE_TINTS = [
  'rgba(255, 107, 87, 0.24)',  // P0 top row
  'rgba(31, 182, 196, 0.24)',  // P1 bottom row
  'rgba(255, 180, 48, 0.26)',  // P2 right col
  'rgba(148, 106, 232, 0.26)', // P3 left col
] as const;

export const LAST_MOVE_TINTS = ['#ffd9d2', '#cbeff2', '#ffebc2', '#e4d8fa'] as const;
export const LAST_WALL_TINTS = ['#9c3c2e', '#166f78', '#a3680e', '#593b94'] as const;
