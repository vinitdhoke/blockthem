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
  'Good luck!',
  'Nice wall!',
  'Well played!',
  'Oops!',
  'Hurry up!',
  'Rematch?',
] as const;

export const AVATARS = ['●', '◆', '▲', '★', '❖', '✦', '♟', '♜', '🔥', '🌿', '🌊', '⚡'] as const;

// Player palette tokens
export const PLAYER_COLORS = ['var(--p1)', 'var(--p2)', 'var(--p3)', 'var(--p4)'] as const;
export const PLAYER_LIGHTS = ['var(--p1-light)', 'var(--p2-light)', 'var(--p3-light)', 'var(--p4-light)'] as const;
export const PLAYER_SOFTS = ['var(--p1-soft)', 'var(--p2-soft)', 'var(--p3-soft)', 'var(--p4-soft)'] as const;

export const FINISH_TILE_TINTS = [
  'rgba(200, 85, 61, 0.22)',  // P0 top row
  'rgba(42, 111, 123, 0.22)', // P1 bottom row
  'rgba(201, 138, 44, 0.24)', // P2 right col
  'rgba(107, 91, 142, 0.24)', // P3 left col
] as const;

export const LAST_MOVE_TINTS = ['#ebd4cd', '#d0e2e5', '#efe3cb', '#e2dce9'] as const;
export const LAST_WALL_TINTS = ['#7c3f30', '#244e56', '#7d561b', '#473c61'] as const;
