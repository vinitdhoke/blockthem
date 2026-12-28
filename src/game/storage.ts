import type { AIDifficulty, PlayerProfile } from './types';

const UID_KEY = 'blockthem_uid';
const PIECE_KEY = 'blockthem_piece_v1';
const WALL_SKIN_KEY = 'blockwall_wall_skin_v1';
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year

export function loadWallSkin(): string {
  try {
    return localStorage.getItem(WALL_SKIN_KEY) || 'owner';
  } catch {
    return 'owner';
  }
}

export function saveWallSkin(skinId: string): void {
  try {
    localStorage.setItem(WALL_SKIN_KEY, skinId);
  } catch {
    // ignore
  }
}

export function loadPawnPiece(): string {
  try {
    return localStorage.getItem(PIECE_KEY) || 'orb';
  } catch {
    return 'orb';
  }
}

export function savePawnPiece(pieceId: string): void {
  try {
    localStorage.setItem(PIECE_KEY, pieceId);
  } catch {
    // ignore
  }
}

export interface UserSettings {
  muted: boolean;
  showHint: boolean;
  difficulty: AIDifficulty;
}

function readCookie(name: string): string | null {
  try {
    const parts = document.cookie ? document.cookie.split('; ') : [];
    for (const part of parts) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx) === name) {
        return decodeURIComponent(part.slice(idx + 1));
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function writeCookie(name: string, value: string): void {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
  } catch {
    // ignore
  }
}

/**
 * Only the user ID is kept client-side (cookie + localStorage).
 * All real profile details (name, avatar, rating, level, stats, settings) live on the server.
 */
export function getOrCreateUserId(): string {
  let id: string | null = null;
  try {
    id = localStorage.getItem(UID_KEY);
  } catch {
    // ignore
  }
  if (!id) {
    id = readCookie(UID_KEY);
  }
  if (!id || !id.trim()) {
    id =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `p_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
  }

  try {
    localStorage.setItem(UID_KEY, id);
  } catch {
    // ignore
  }
  writeCookie(UID_KEY, id);
  return id;
}

export function createDefaultProfile(playerId = getOrCreateUserId()): PlayerProfile {
  return {
    playerId,
    name: `Player ${playerId.slice(-4).toUpperCase()}`,
    avatar: '🦊',
    rating: 600,
    piece: loadPawnPiece(),
    wallSkin: loadWallSkin(),
  };
}

export function loadProfile(): PlayerProfile {
  return createDefaultProfile(getOrCreateUserId());
}

export function saveProfile(profile: PlayerProfile): void {
  // Keep only the ID locally; profile details are persisted on the server via /api/user
  try {
    localStorage.setItem(UID_KEY, profile.playerId);
  } catch {
    // ignore
  }
  writeCookie(UID_KEY, profile.playerId);
}

export function loadSettings(): UserSettings {
  return { muted: false, showHint: false, difficulty: 'medium' };
}

export function saveSettings(_settings: UserSettings): void {
  // Persisted server-side via /api/user
}
