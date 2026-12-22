import {
  applyAction,
  findShortestPath,
  getLegalMoves,
  getOpponents,
  getPlayerCount,
  shortestPathLength,
  validateWall,
} from './engine';
import type { AIDifficulty, GameAction, GameState, PlayerId, WallOrientation } from './types';

function getLeadingOpponent(state: GameState, player: PlayerId): { opp: PlayerId; dist: number } {
  const opps = getOpponents(player, getPlayerCount(state));
  let bestOpp = opps[0];
  let bestDist = Infinity;
  for (const opp of opps) {
    const d = shortestPathLength(state, opp);
    if (d < bestDist) {
      bestDist = d;
      bestOpp = opp;
    }
  }
  return { opp: bestOpp, dist: bestDist };
}

function evaluate(state: GameState, perspective: PlayerId): number {
  if (state.winner === perspective) return 10000;
  if (state.winner !== null) return -10000;

  const myDist = shortestPathLength(state, perspective);
  const { opp, dist: oppDist } = getLeadingOpponent(state, perspective);

  // Mild wall value so the bot willingly spends walls to force real detours like a human
  const wallBonus = (state.wallsLeft[perspective] - state.wallsLeft[opp]) * 0.2;
  const pos = state.pawns[perspective];
  const centerCoord = perspective === 0 || perspective === 1 ? pos.col : pos.row;
  const centerBonus = -Math.abs(centerCoord - 4) * 0.08;

  return (oppDist - myDist) * 3.4 + wallBonus + centerBonus;
}

function getCandidateWalls(state: GameState, player: PlayerId): GameAction[] {
  if ((state.wallsLeft[player] ?? 0) <= 0) return [];
  const { opp } = getLeadingOpponent(state, player);
  const seen = new Set<string>();
  const candidates: GameAction[] = [];

  const addNear = (r: number, c: number, radius = 1) => {
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const wr = r + dr;
        const wc = c + dc;
        if (wr < 0 || wr >= state.size - 1 || wc < 0 || wc >= state.size - 1) continue;
        for (const orientation of ['h', 'v'] as WallOrientation[]) {
          const key = `${wr},${wc},${orientation}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (validateWall(state, wr, wc, orientation, player).valid) {
            candidates.push({ type: 'wall', row: wr, col: wc, orientation });
          }
        }
      }
    }
  };

  // Focus on the leading opponent's shortest path (front 5 cells)
  const oppPath = findShortestPath(state, opp);
  const limit = Math.min(oppPath.length, 5);
  for (let i = 0; i < limit; i++) {
    addNear(oppPath[i].row, oppPath[i].col, i < 2 ? 1 : 0);
  }

  // Also consider defensive walls around our own pawn
  addNear(state.pawns[player].row, state.pawns[player].col, 0);

  return candidates;
}

function scoreQuickWall(state: GameState, action: GameAction, player: PlayerId): number {
  const beforeMy = shortestPathLength(state, player);
  const { opp, dist: beforeOpp } = getLeadingOpponent(state, player);
  const res = applyAction(state, action, player);
  if (!res.ok) return -999;
  const afterMy = shortestPathLength(res.state, player);
  const afterOpp = shortestPathLength(res.state, opp);
  const deltaOpp = afterOpp - beforeOpp;
  const deltaMy = afterMy - beforeMy;
  return deltaOpp * 2.8 - deltaMy * 3.1;
}

/**
 * Picks a human-like blocking wall when available that genuinely extends the opponent's path.
 */
function pickSmartWall(
  state: GameState,
  player: PlayerId,
  minGain: number,
  topPool: number,
): { action: GameAction; gain: number } | null {
  const walls = getCandidateWalls(state, player)
    .map((action) => ({ action, gain: scoreQuickWall(state, action, player) }))
    .filter((entry) => entry.gain >= minGain)
    .sort((a, b) => b.gain - a.gain)
    .slice(0, topPool);

  if (walls.length === 0) return null;
  const pick = walls[Math.floor(Math.random() * walls.length)];
  return pick;
}

export function chooseAIMove(state: GameState, difficulty: AIDifficulty): GameAction {
  const player = state.turn;
  const legalMoves = getLegalMoves(state, player);
  const moveActions: GameAction[] = legalMoves.map((m) => ({
    type: 'move',
    row: m.row,
    col: m.col,
  }));

  if (moveActions.length === 0) {
    const walls = getCandidateWalls(state, player);
    return walls[0];
  }

  // Always take an immediate winning move
  for (const action of moveActions) {
    const res = applyAction(state, action, player);
    if (res.ok && res.state.winner === player) {
      return action;
    }
  }

  const wallsLeft = state.wallsLeft[player] ?? 0;
  const myDist = shortestPathLength(state, player);
  const { dist: oppDist } = getLeadingOpponent(state, player);
  const earlyGame = state.moveCount < 2; // Humans usually step forward before walling

  if (difficulty === 'easy') {
    // Actively places realistic blocking walls so the game feels genuinely human & interactive
    if (!earlyGame && wallsLeft > 0) {
      const wantWall =
        oppDist <= 3
          ? Math.random() < 0.72
          : oppDist <= 6
            ? Math.random() < 0.48
            : Math.random() < 0.32;

      if (wantWall) {
        const smart = pickSmartWall(state, player, 0.8, 5);
        if (smart) return smart.action;
      }
    }

    // Mostly advance on shortest path with occasional human wobble
    if (Math.random() < 0.18) {
      return moveActions[Math.floor(Math.random() * moveActions.length)];
    }
    let best = moveActions[0];
    let bestDist = Infinity;
    for (const action of moveActions) {
      const res = applyAction(state, action, player);
      if (!res.ok) continue;
      const dist = shortestPathLength(res.state, player);
      if (dist < bestDist) {
        bestDist = dist;
        best = action;
      }
    }
    return best;
  }

  if (difficulty === 'medium') {
    // Best pawn move
    let bestMove = moveActions[0];
    let bestMoveScore = -Infinity;
    for (const action of moveActions) {
      const res = applyAction(state, action, player);
      if (!res.ok) continue;
      const score = evaluate(res.state, player) + (Math.random() - 0.5) * 0.45;
      if (score > bestMoveScore) {
        bestMoveScore = score;
        bestMove = action;
      }
    }

    // Actively consider strategic walls (especially when opponent is ahead or nearing finish)
    if (!earlyGame && wallsLeft > 0) {
      const behind = oppDist < myDist;
      const urgent = oppDist <= 4;
      const wallProb = urgent ? 0.85 : behind ? 0.68 : 0.46;

      if (Math.random() < wallProb) {
        const smart = pickSmartWall(state, player, 1.0, 4);
        if (smart) {
          const res = applyAction(state, smart.action, player);
          if (res.ok) {
            const wallScore = evaluate(res.state, player) + (Math.random() - 0.5) * 0.35;
            // Slightly prefer placing a good detour wall to make the duel feel dynamic & human
            if (wallScore >= bestMoveScore - 0.5) {
              return smart.action;
            }
          }
        }
      }
    }

    return bestMove;
  }

  // Hard / Expert / Legendary: 2-ply tactical search weighing both moves and smart walls
  const wallCandidates =
    !earlyGame && wallsLeft > 0
      ? getCandidateWalls(state, player)
          .map((action) => ({ action, quick: scoreQuickWall(state, action, player) }))
          .filter((entry) => entry.quick >= 0.9)
          .sort((a, b) => b.quick - a.quick)
          .slice(0, getPlayerCount(state) > 2 ? 8 : 14)
          .map((entry) => entry.action)
      : [];

  const rootActions = [...moveActions, ...wallCandidates];

  let bestAction = moveActions[0];
  let bestScore = -Infinity;

  for (const action of rootActions) {
    const res1 = applyAction(state, action, player);
    if (!res1.ok) continue;
    if (res1.state.winner === player) return action;

    const nextOpp = res1.state.turn;
    const oppMoves: GameAction[] = getLegalMoves(res1.state, nextOpp).map((m) => ({
      type: 'move',
      row: m.row,
      col: m.col,
    }));

    const oppWalls = getCandidateWalls(res1.state, nextOpp)
      .map((w) => ({ action: w, quick: scoreQuickWall(res1.state, w, nextOpp) }))
      .filter((entry) => entry.quick >= 1.2)
      .sort((a, b) => b.quick - a.quick)
      .slice(0, 6)
      .map((entry) => entry.action);

    const oppActions = [...oppMoves, ...oppWalls];

    let worstForMe = Infinity;
    for (const oppAction of oppActions) {
      const res2 = applyAction(res1.state, oppAction, nextOpp);
      if (!res2.ok) continue;
      const val = evaluate(res2.state, player);
      if (val < worstForMe) {
        worstForMe = val;
      }
    }

    const score =
      (worstForMe === Infinity ? evaluate(res1.state, player) : worstForMe) +
      (Math.random() - 0.5) * 0.2;
    if (score > bestScore) {
      bestScore = score;
      bestAction = action;
    }
  }

  return bestAction;
}
