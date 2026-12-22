import type { AIDifficulty } from './types';

export const INITIAL_RATING = 600;
export const MIN_RATING = 100;

export interface LevelInfo {
  label: 'Noob' | 'Easy' | 'Medium' | 'Hard' | 'Expert' | 'Legendary';
  difficulty: AIDifficulty;
  color: string;
}

export function getLevelForRating(rating: number): LevelInfo {
  if (rating < 350) {
    return { label: 'Noob', difficulty: 'easy', color: '#8C7B6E' };
  }
  if (rating < 550) {
    return { label: 'Easy', difficulty: 'easy', color: '#2E9E66' };
  }
  if (rating < 800) {
    return { label: 'Medium', difficulty: 'medium', color: '#1F99A6' };
  }
  if (rating < 1100) {
    return { label: 'Hard', difficulty: 'hard', color: '#D98218' };
  }
  if (rating < 1400) {
    return { label: 'Expert', difficulty: 'hard', color: '#D94B38' };
  }
  return { label: 'Legendary', difficulty: 'hard', color: '#7D4AD6' };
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
