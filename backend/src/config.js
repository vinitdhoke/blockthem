import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PORT = Number(process.env.PORT || 8787);
export const ROOM_TTL_MS = Number(process.env.ROOM_TTL_MS || 30 * 60 * 1000);
export const TURN_CLOCK_MS = 120_000; // 2 minutes total clock per player
export const RECONNECT_WINDOW_MS = 20_000; // 20 seconds to rejoin after disconnect/leave
export const MAX_ROOM_PLAYERS = 4;
export const MAX_CHAT_LEN = 200;

export const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
export const LEADERBOARD_FILE = path.join(DATA_DIR, 'leaderboard.json');

// Exclude ambiguous chars for readable room codes
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(existingRooms) {
  for (let attempt = 0; attempt < 24; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
    }
    if (!existingRooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function sanitizeName(name) {
  const clean = String(name || '').trim().slice(0, 20);
  return clean || 'Player';
}

export function sanitizeAvatar(avatar) {
  const clean = String(avatar || '').trim().slice(0, 8);
  return clean || '●';
}
