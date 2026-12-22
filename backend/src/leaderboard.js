import fs from 'node:fs';
import { DATA_DIR, LEADERBOARD_FILE } from './config.js';

export class LeaderboardStore {
  constructor() {
    /** @type {Map<string, { playerId: string, name: string, avatar: string, wins: number, losses: number, games: number, updatedAt: number }>} */
    this.entries = new Map();
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(LEADERBOARD_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(LEADERBOARD_FILE, 'utf8'));
      if (!Array.isArray(raw)) return;
      for (const entry of raw) {
        if (entry && entry.playerId) {
          this.entries.set(entry.playerId, entry);
        }
      }
    } catch {
      // Start clean if file is unreadable
    }
  }

  save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify([...this.entries.values()], null, 2));
    } catch {
      // Ignore write failures in read-only environments
    }
  }

  getSorted() {
    return [...this.entries.values()]
      .filter((e) => e.games > 0)
      .sort((a, b) => b.wins - a.wins || a.losses - b.losses || b.updatedAt - a.updatedAt)
      .slice(0, 50)
      .map((e, i) => ({
        rank: i + 1,
        playerId: e.playerId,
        name: e.name,
        avatar: e.avatar,
        wins: e.wins,
        losses: e.losses,
        games: e.games,
      }));
  }

  recordMatch(room) {
    if (!room.state || room.state.winner === null || room.recordedResult) return false;
    room.recordedResult = true;
    const winnerSeat = room.state.winner;
    const now = Date.now();

    room.seats.forEach((seat, idx) => {
      if (!seat) return;
      const prev = this.entries.get(seat.playerId) || {
        playerId: seat.playerId,
        name: seat.name,
        avatar: seat.avatar,
        wins: 0,
        losses: 0,
        games: 0,
        updatedAt: now,
      };
      prev.name = seat.name;
      prev.avatar = seat.avatar;
      prev.games += 1;
      if (idx === winnerSeat) prev.wins += 1;
      else prev.losses += 1;
      prev.updatedAt = now;
      this.entries.set(seat.playerId, prev);
    });

    this.save();
    return true;
  }
}
