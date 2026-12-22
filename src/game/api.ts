import type { AIDifficulty, LeaderboardEntry } from './types';

export interface ServerUser {
  playerId: string;
  name: string;
  avatar: string;
  rating: number;
  level: string;
  wins: number;
  losses: number;
  games: number;
  settings: {
    muted: boolean;
    showHint: boolean;
    difficulty: AIDifficulty;
  };
  updatedAt?: number;
}

export interface UpdateUserPayload {
  playerId: string;
  name?: string;
  avatar?: string;
  muted?: boolean;
  showHint?: boolean;
  difficulty?: AIDifficulty;
}

export async function fetchUserFromServer(playerId: string): Promise<ServerUser | null> {
  try {
    const res = await fetch(`/api/user?id=${encodeURIComponent(playerId)}`);
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: ServerUser };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function updateUserOnServer(payload: UpdateUserPayload): Promise<ServerUser | null> {
  try {
    const res = await fetch('/api/user', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { user?: ServerUser };
    return data.user ?? null;
  } catch {
    return null;
  }
}

export async function reportMatchResultOnServer(
  playerId: string,
  opponentRating: number,
  won: boolean,
  updateRating = true,
): Promise<{ user: ServerUser; delta: number; leaderboard?: LeaderboardEntry[] } | null> {
  try {
    const res = await fetch('/api/match-result', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId, opponentRating, won, updateRating }),
    });
    if (!res.ok) return null;
    return (await res.json()) as { user: ServerUser; delta: number; leaderboard?: LeaderboardEntry[] };
  } catch {
    return null;
  }
}

export async function fetchLeaderboardFromServer(): Promise<LeaderboardEntry[]> {
  const res = await fetch('/leaderboard');
  if (!res.ok) throw new Error('Leaderboard fetch failed');
  const data = (await res.json()) as { entries?: LeaderboardEntry[] };
  return Array.isArray(data.entries) ? data.entries : [];
}

export async function sendPresenceHeartbeat(playerId: string): Promise<void> {
  try {
    await fetch('/api/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ playerId }),
    });
  } catch {
    // ignore transient offline errors
  }
}
