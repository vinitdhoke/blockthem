import { applyAction, createInitialState } from './engine';
import type { GameAction, GameState, PlayerId, WallOrientation } from './types';

const REPLAYS_KEY = 'blockthem_saved_replays_v1';
const MAX_SAVED_REPLAYS = 25;

export interface RecordedStep {
  player: PlayerId;
  action: GameAction;
}

export interface SavedReplay {
  id: string;
  title: string;
  createdAt: number;
  playerCount: number;
  mySeat: number;
  winner: PlayerId | null;
  steps: RecordedStep[];
}

export function loadSavedReplays(): SavedReplay[] {
  try {
    const raw = localStorage.getItem(REPLAYS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is SavedReplay =>
        Boolean(r) &&
        typeof r.id === 'string' &&
        typeof r.playerCount === 'number' &&
        Array.isArray(r.steps),
    );
  } catch {
    return [];
  }
}

export function saveReplayLocal(replay: SavedReplay): SavedReplay[] {
  const existing = loadSavedReplays().filter((r) => r.id !== replay.id);
  const next = [replay, ...existing].slice(0, MAX_SAVED_REPLAYS);
  try {
    localStorage.setItem(REPLAYS_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function deleteReplayLocal(id: string): SavedReplay[] {
  const next = loadSavedReplays().filter((r) => r.id !== id);
  try {
    localStorage.setItem(REPLAYS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

/**
 * Reconstructs the exact board state at stepIndex (0 = starting baseline positions).
 */
export function buildReplayStateAt(replay: SavedReplay, stepIndex: number): GameState {
  const pCount = Math.max(2, Math.min(4, replay.playerCount || 2));
  let cur = createInitialState(pCount);
  const limit = Math.max(0, Math.min(stepIndex, replay.steps.length));
  for (let i = 0; i < limit; i++) {
    const step = replay.steps[i];
    const res = applyAction(cur, step.action, step.player);
    if (res.ok) cur = res.state;
  }
  return cur;
}

/**
 * Zero-DB sharing: packs playerCount + moves into a tiny URL-safe string.
 * Format: "<playerCount>.<winner|_>.<step1>.<step2>..."
 *   move step: "m<player><row><col>"
 *   wall step: "w<player><row><col><h|v>"
 */
export function encodeReplayParam(replay: SavedReplay): string {
  const w = replay.winner === null ? '_' : String(replay.winner);
  const encodedSteps = replay.steps.map((s) => {
    if (s.action.type === 'move') {
      return `m${s.player}${s.action.row}${s.action.col}`;
    }
    return `w${s.player}${s.action.row}${s.action.col}${s.action.orientation}`;
  });
  return `${replay.playerCount}.${w}.${encodedSteps.join('')}`;
}

export function buildReplayShareUrl(replay: SavedReplay): string {
  const url = new URL(window.location.origin + window.location.pathname);
  url.searchParams.set('replay', encodeReplayParam(replay));
  return url.toString();
}

export function decodeReplayParam(raw: string): SavedReplay | null {
  try {
    const parts = raw.split('.');
    if (parts.length < 3) return null;
    const playerCount = Number(parts[0]);
    if (!Number.isInteger(playerCount) || playerCount < 2 || playerCount > 4) return null;
    const winner = parts[1] === '_' ? null : (Number(parts[1]) as PlayerId);
    const body = parts[2];
    const steps: RecordedStep[] = [];
    let i = 0;
    while (i < body.length) {
      const kind = body[i];
      if (kind === 'm' && i + 4 <= body.length) {
        const player = Number(body[i + 1]) as PlayerId;
        const row = Number(body[i + 2]);
        const col = Number(body[i + 3]);
        steps.push({ player, action: { type: 'move', row, col } });
        i += 4;
      } else if (kind === 'w' && i + 5 <= body.length) {
        const player = Number(body[i + 1]) as PlayerId;
        const row = Number(body[i + 2]);
        const col = Number(body[i + 3]);
        const orientation = (body[i + 4] === 'v' ? 'v' : 'h') as WallOrientation;
        steps.push({ player, action: { type: 'wall', row, col, orientation } });
        i += 5;
      } else {
        break;
      }
    }
    if (steps.length === 0) return null;
    return {
      id: `shared_${Date.now()}`,
      title: 'Shared Game',
      createdAt: Date.now(),
      playerCount,
      mySeat: 0,
      winner: winner !== null && winner >= 0 && winner < playerCount ? winner : null,
      steps,
    };
  } catch {
    return null;
  }
}

export function exportReplayJson(replay: SavedReplay): string {
  return JSON.stringify(replay, null, 2);
}
