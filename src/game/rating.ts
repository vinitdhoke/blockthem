import type { AIDifficulty } from './types';

export const INITIAL_RATING = 600;
export const MIN_RATING = 100;

export interface LevelInfo {
  label:
    | 'Beginner'
    | 'Casual'
    | 'Intermediate'
    | 'Club Player'
    | 'Expert'
    | 'Master'
    | 'Grandmaster';
  difficulty: AIDifficulty;
  color: string;
}

/**
 * Chess.com-style rating tiers.
 */
export function getLevelForRating(rating: number): LevelInfo {
  if (rating < 400) {
    return { label: 'Beginner', difficulty: 'easy', color: '#9e9b94' };
  }
  if (rating < 700) {
    return { label: 'Casual', difficulty: 'easy', color: '#81b64c' };
  }
  if (rating < 1000) {
    return { label: 'Intermediate', difficulty: 'medium', color: '#22c1d6' };
  }
  if (rating < 1300) {
    return { label: 'Club Player', difficulty: 'medium', color: '#f5a623' };
  }
  if (rating < 1600) {
    return { label: 'Expert', difficulty: 'hard', color: '#e66c37' };
  }
  if (rating < 2000) {
    return { label: 'Master', difficulty: 'hard', color: '#e04f4f' };
  }
  return { label: 'Grandmaster', difficulty: 'hard', color: '#a86cf0' };
}

/**
 * Standard Chess.com-style Elo rating update (K = 32).
 * Returns the new rating and signed delta.
 */
export function computeEloUpdate(
  playerRating: number,
  opponentRating: number,
  won: boolean,
  kFactor = 32,
): { newRating: number; delta: number } {
  const expected = 1 / (1 + Math.pow(10, (opponentRating - playerRating) / 400));
  const score = won ? 1 : 0;
  const rawDelta = Math.round(kFactor * (score - expected));
  // Ensure every decisive match moves the score by at least ±8
  const delta = won ? Math.max(8, rawDelta) : Math.min(-8, rawDelta);
  const newRating = Math.max(MIN_RATING, playerRating + delta);
  return { newRating, delta: newRating - playerRating };
}

/**
 * Generates an opponent rating equal to or slightly higher than the player's rating.
 */
export function pickMatchedRating(playerRating: number): number {
  const boost = Math.floor(Math.random() * 46); // 0 .. +45
  return Math.max(MIN_RATING, playerRating + boost);
}

/**
 * Maps player's rating to an opponent difficulty. Defaults to 'easy' if rating is invalid.
 */
export function pickMatchedDifficulty(playerRating?: number): AIDifficulty {
  if (typeof playerRating !== 'number' || !Number.isFinite(playerRating)) {
    return 'easy';
  }
  return getLevelForRating(playerRating).difficulty;
}
