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

  const wallBonus = (state.wallsLeft[perspective] - state.wallsLeft[opp]) * 0.45;
  // Mild preference for staying centered relative to goal axis
  const pos = state.pawns[perspective];
  const centerCoord = perspective === 0 || perspective === 1 ? pos.col : pos.row;
  const centerBonus = -Math.abs(centerCoord - 4) * 0.08;

  return (oppDist - myDist) * 3.2 + wallBonus + centerBonus;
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

  // Focus on the first few cells of the leading opponent's shortest path
  const oppPath = findShortestPath(state, opp);
  const limit = Math.min(oppPath.length, 4);
  for (let i = 0; i < limit; i++) {
    addNear(oppPath[i].row, oppPath[i].col, i === 0 ? 1 : 0);
  }

  // Also allow defensive walls near our own pawn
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
  return deltaOpp * 2.5 - deltaMy * 3.0;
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

  // Immediate win check across all difficulties
  for (const action of moveActions) {
    const res = applyAction(state, action, player);
    if (res.ok && res.state.winner === player) {
      return action;
    }
  }

  if (difficulty === 'easy') {
    if ((state.wallsLeft[player] ?? 0) > 0 && Math.random() < 0.25) {
      const walls = getCandidateWalls(state, player);
      if (walls.length > 0) {
        return walls[Math.floor(Math.random() * walls.length)];
      }
    }
    if (Math.random() < 0.3) {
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
    let bestAction = moveActions[0];
    let bestScore = -Infinity;

    for (const action of moveActions) {
      const res = applyAction(state, action, player);
      if (!res.ok) continue;
      const score = evaluate(res.state, player) + (Math.random() - 0.5) * 0.6;
      if (score > bestScore) {
        bestScore = score;
        bestAction = action;
      }
    }

    const { dist: oppDist } = getLeadingOpponent(state, player);
    if ((state.wallsLeft[player] ?? 0) > 0 && (oppDist <= 5 || Math.random() < 0.55)) {
      const walls = getCandidateWalls(state, player);
      for (const action of walls) {
        const gain = scoreQuickWall(state, action, player);
        if (gain < 1.5) continue;
        const res = applyAction(state, action, player);
        if (!res.ok) continue;
        const score = evaluate(res.state, player) + (Math.random() - 0.5) * 0.5;
        if (score > bestScore) {
          bestScore = score;
          bestAction = action;
        }
      }
    }

    return bestAction;
  }

  // Hard: lookahead against next active player (works cleanly for 2, 3, or 4 players)
  const wallCandidates = getCandidateWalls(state, player)
    .map((action) => ({ action, quick: scoreQuickWall(state, action, player) }))
    .filter((entry) => entry.quick >= 1.0)
    .sort((a, b) => b.quick - a.quick)
    .slice(0, getPlayerCount(state) > 2 ? 8 : 12)
    .map((entry) => entry.action);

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
      .filter((entry) => entry.quick >= 1.5)
      .sort((a, b) => b.quick - a.quick)
      .slice(0, 5)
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
      (Math.random() - 0.5) * 0.15;
    if (score > bestScore) {
      bestScore = score;
      bestAction = action;
    }
  }

  return bestAction;
}
