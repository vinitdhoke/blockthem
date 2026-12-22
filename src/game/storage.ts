import type { AIDifficulty, PlayerProfile } from './types';

const STORAGE_PROFILE_KEY = 'blockade_profile_v1';
const STORAGE_SETTINGS_KEY = 'blockade_settings_v1';

export interface UserSettings {
  muted: boolean;
  showHint: boolean;
  difficulty: AIDifficulty;
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(STORAGE_PROFILE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as PlayerProfile;
      if (p.playerId && p.name) return p;
    }
  } catch {
    // ignore storage errors
  }
  const fresh: PlayerProfile = {
    playerId:
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `p_${Math.random().toString(36).slice(2, 12)}`,
    name: `Player ${Math.floor(100 + Math.random() * 900)}`,
    avatar: '🦊',
  };
  saveProfile(fresh);
  return fresh;
}

export function saveProfile(profile: PlayerProfile): void {
  try {
    localStorage.setItem(STORAGE_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function loadSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<UserSettings>;
      return {
        muted: Boolean(s.muted),
        showHint: Boolean(s.showHint),
        difficulty: s.difficulty === 'easy' || s.difficulty === 'hard' ? s.difficulty : 'medium',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { muted: false, showHint: false, difficulty: 'medium' };
}

export function saveSettings(settings: UserSettings): void {
  try {
    localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}
