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

export const QUICK_EMOJIS = ['👏', '🔥', '😎', '😅', '🤯', '🧱', '🍀', '🤝'] as const;

export interface WallSkinOption {
  id: string;
  label: string;
  preview: string;
  stroke: string;
  glow: string;
}

export const WALL_SKINS: WallSkinOption[] = [
  { id: 'owner', label: 'Player Color', preview: 'linear-gradient(90deg, #ff6b57, #22c1d6)', stroke: '#181714', glow: 'rgba(255,255,255,0.22)' },
  { id: 'neon', label: 'Neon Laser', preview: 'linear-gradient(90deg, #81b64c, #b7f57a)', stroke: '#4c7a22', glow: 'rgba(129,182,76,0.55)' },
  { id: 'steel', label: 'Steel Beam', preview: 'linear-gradient(90deg, #8d99ae, #edf2f4)', stroke: '#4a5568', glow: 'rgba(237,242,244,0.35)' },
  { id: 'gold', label: 'Obsidian Gold', preview: 'linear-gradient(90deg, #d99b18, #ffe082)', stroke: '#2b2416', glow: 'rgba(245,180,48,0.45)' },
  { id: 'lava', label: 'Lava Core', preview: 'linear-gradient(90deg, #e03131, #ff922b)', stroke: '#5c1414', glow: 'rgba(255,107,87,0.5)' },
  { id: 'ice', label: 'Crystal Ice', preview: 'linear-gradient(90deg, #0ea5e9, #bae6fd)', stroke: '#0c4a6e', glow: 'rgba(56,189,248,0.48)' },
];

export function getWallSkin(id?: string): WallSkinOption {
  return WALL_SKINS.find((s) => s.id === id) ?? WALL_SKINS[0];
}

export const AVATARS = ['🦊', '🐼', '🐸', '🦁', '🐙', '🦄', '🐯', '🐨', '🐧', '🦋', '🐲', '🦉'] as const;

export interface PawnPieceOption {
  id: string;
  label: string;
  icon: string;
}

export const PAWN_PIECES: PawnPieceOption[] = [
  { id: 'orb', label: 'Glow Orb', icon: '' },
  { id: 'ring', label: 'DuoOrb', icon: '◎' },
  { id: 'diamond', label: 'Diamond', icon: '◆' },
  { id: 'crown', label: 'Crown', icon: '♛' },
  { id: 'hex', label: 'Hex', icon: '⬡' },
  { id: 'flag-in', label: 'India', icon: '🇮🇳' },
  { id: 'flag-us', label: 'USA', icon: '🇺🇸' },
  { id: 'flag-gb', label: 'UK', icon: '🇬🇧' },
  { id: 'flag-jp', label: 'Japan', icon: '🇯🇵' },
  { id: 'flag-br', label: 'Brazil', icon: '🇧🇷' },
  { id: 'flag-es', label: 'Spain', icon: '🇪🇸' },
  { id: 'flag-fr', label: 'France', icon: '🇫🇷' },
];

export function getPawnPieceIcon(pieceId?: string): string {
  if (!pieceId || pieceId === 'orb' || pieceId === 'disc') return '';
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
