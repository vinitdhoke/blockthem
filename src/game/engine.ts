import type {
  Cell,
  GameAction,
  GameState,
  PlayerId,
  Wall,
  WallOrientation,
  WallValidationResult,
} from './types';

export const BOARD_SIZE = 9;
export const STARTING_WALLS = 10;

export function getPlayerCount(state: GameState): number {
  return state.pawns.length;
}

export function getStartingWalls(playerCount: number): number {
  if (playerCount <= 2) return 10;
  if (playerCount === 3) return 7;
  return 5;
}

export function isGoalCell(player: PlayerId, row: number, col: number, size = BOARD_SIZE): boolean {
  switch (player) {
    case 0:
      return row === 0;
    case 1:
      return row === size - 1;
    case 2:
      return col === size - 1;
    case 3:
      return col === 0;
  }
}

export function nextPlayer(player: PlayerId, playerCount: number): PlayerId {
  return ((player + 1) % playerCount) as PlayerId;
}

export function getOpponents(player: PlayerId, playerCount: number): PlayerId[] {
  const opps: PlayerId[] = [];
  for (let i = 0; i < playerCount; i++) {
    if (i !== player) opps.push(i as PlayerId);
  }
  return opps;
}

export function getActivePlayers(state: GameState): PlayerId[] {
  const active: PlayerId[] = [];
  const count = getPlayerCount(state);
  const elim = state.eliminated ?? [];
  for (let i = 0; i < count; i++) {
    if (!elim.includes(i as PlayerId)) active.push(i as PlayerId);
  }
  return active;
}

export function eliminatePlayer(state: GameState, player: PlayerId, reason: 'resign' | 'timeout' | 'disconnect' = 'resign'): GameState {
  if (state.winner !== null) return cloneState(state);
  const next = cloneState(state);
  const elim = next.eliminated ?? [];
  if (!elim.includes(player)) elim.push(player);
  next.eliminated = elim;

  const active = getActivePlayers(next);
  if (active.length === 1) {
    next.winner = active[0];
    next.winReason = reason;
  } else if (next.turn === player && active.length > 0) {
    const count = getPlayerCount(next);
    for (let step = 1; step <= count; step++) {
      const cand = ((player + step) % count) as PlayerId;
      if (!elim.includes(cand)) {
        next.turn = cand;
        break;
      }
    }
  }
  return next;
}

export function createInitialState(playerCount = 2): GameState {
  const count = Math.max(2, Math.min(4, playerCount));
  const wallsPerPlayer = getStartingWalls(count);

  const startingPawns: Cell[] = [
    { row: BOARD_SIZE - 1, col: 4 }, // P0: bottom -> top
    { row: 0, col: 4 },              // P1: top -> bottom
    { row: 4, col: 0 },              // P2: left -> right
    { row: 4, col: BOARD_SIZE - 1 }, // P3: right -> left
  ];

  return {
    size: BOARD_SIZE,
    pawns: startingPawns.slice(0, count),
    wallsLeft: Array(count).fill(wallsPerPlayer),
    walls: [],
    turn: 0,
    winner: null,
    winReason: null,
    eliminated: [],
    lastAction: null,
    moveCount: 0,
  };
}

export function cloneState(state: GameState): GameState {
  return {
    size: state.size,
    pawns: state.pawns.map((p) => ({ row: p.row, col: p.col })),
    wallsLeft: [...state.wallsLeft],
    walls: state.walls.map((w) => ({ ...w })),
    turn: state.turn,
    winner: state.winner,
    winReason: state.winReason ?? null,
    eliminated: [...(state.eliminated ?? [])],
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    moveCount: state.moveCount,
  };
}

function inBounds(row: number, col: number, size: number): boolean {
  return row >= 0 && row < size && col >= 0 && col < size;
}

/**
 * Returns true if a wall blocks direct orthogonal movement between two adjacent cells.
 */
export function isBlockedByWalls(
  walls: Wall[],
  r1: number,
  c1: number,
  r2: number,
  c2: number,
): boolean {
  const dr = r2 - r1;
  const dc = c2 - c1;

  if (Math.abs(dr) + Math.abs(dc) !== 1) return true;

  if (dr === 1) {
    for (const w of walls) {
      if (w.orientation === 'h' && w.row === r1 && (w.col === c1 || w.col === c1 - 1)) {
        return true;
      }
    }
  } else if (dr === -1) {
    for (const w of walls) {
      if (w.orientation === 'h' && w.row === r2 && (w.col === c1 || w.col === c1 - 1)) {
        return true;
      }
    }
  } else if (dc === 1) {
    for (const w of walls) {
      if (w.orientation === 'v' && w.col === c1 && (w.row === r1 || w.row === r1 - 1)) {
        return true;
      }
    }
  } else if (dc === -1) {
    for (const w of walls) {
      if (w.orientation === 'v' && w.col === c2 && (w.row === r1 || w.row === r1 - 1)) {
        return true;
      }
    }
  }

  return false;
}

function checkWallGeometry(
  walls: Wall[],
  row: number,
  col: number,
  orientation: WallOrientation,
  size: number,
): WallValidationResult {
  if (
    !Number.isInteger(row) ||
    !Number.isInteger(col) ||
    row < 0 ||
    row >= size - 1 ||
    col < 0 ||
    col >= size - 1
  ) {
    return { valid: false, reason: 'out_of_bounds' };
  }

  for (const w of walls) {
    if (w.row === row && w.col === col) {
      return { valid: false, reason: w.orientation === orientation ? 'overlap' : 'crossing' };
    }
    if (orientation === 'h' && w.orientation === 'h' && w.row === row && Math.abs(w.col - col) === 1) {
      return { valid: false, reason: 'overlap' };
    }
    if (orientation === 'v' && w.orientation === 'v' && w.col === col && Math.abs(w.row - row) === 1) {
      return { valid: false, reason: 'overlap' };
    }
  }

  return { valid: true };
}

/**
 * Computes shortest path length from a player's current cell to their goal edge via BFS.
 * Returns Infinity if completely trapped.
 */
export function shortestPathLength(state: GameState, player: PlayerId, extraWall?: Wall): number {
  const { size, pawns } = state;
  const walls = extraWall ? [...state.walls, extraWall] : state.walls;
  const start = pawns[player];
  if (!start) return Infinity;

  if (isGoalCell(player, start.row, start.col, size)) return 0;

  const total = size * size;
  const visited = new Uint8Array(total);
  const queueR = new Int8Array(total);
  const queueC = new Int8Array(total);
  const queueD = new Uint8Array(total);

  let head = 0;
  let tail = 0;
  visited[start.row * size + start.col] = 1;
  queueR[tail] = start.row;
  queueC[tail] = start.col;
  queueD[tail] = 0;
  tail++;

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  while (head < tail) {
    const r = queueR[head];
    const c = queueC[head];
    const d = queueD[head];
    head++;

    for (let i = 0; i < 4; i++) {
      const nr = r + dirs[i][0];
      const nc = c + dirs[i][1];
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const idx = nr * size + nc;
      if (visited[idx]) continue;
      if (isBlockedByWalls(walls, r, c, nr, nc)) continue;
      if (isGoalCell(player, nr, nc, size)) return d + 1;
      visited[idx] = 1;
      queueR[tail] = nr;
      queueC[tail] = nc;
      queueD[tail] = d + 1;
      tail++;
    }
  }

  return Infinity;
}

/**
 * Returns one shortest path (list of cells including start and goal) for subtle hint visualization.
 */
export function findShortestPath(state: GameState, player: PlayerId): Cell[] {
  const { size, pawns, walls } = state;
  const start = pawns[player];
  if (!start) return [];

  if (isGoalCell(player, start.row, start.col, size)) return [{ ...start }];

  const total = size * size;
  const visited = new Uint8Array(total);
  const parent = new Int16Array(total).fill(-1);
  const queueR = new Int8Array(total);
  const queueC = new Int8Array(total);

  let head = 0;
  let tail = 0;
  const startIdx = start.row * size + start.col;
  visited[startIdx] = 1;
  queueR[tail] = start.row;
  queueC[tail] = start.col;
  tail++;

  const dirs =
    player === 0
      ? [[-1, 0], [0, -1], [0, 1], [1, 0]]
      : player === 1
        ? [[1, 0], [0, -1], [0, 1], [-1, 0]]
        : player === 2
          ? [[0, 1], [-1, 0], [1, 0], [0, -1]]
          : [[0, -1], [-1, 0], [1, 0], [0, 1]];

  while (head < tail) {
    const r = queueR[head];
    const c = queueC[head];
    const curIdx = r * size + c;
    head++;

    for (let i = 0; i < 4; i++) {
      const nr = r + dirs[i][0];
      const nc = c + dirs[i][1];
      if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
      const idx = nr * size + nc;
      if (visited[idx]) continue;
      if (isBlockedByWalls(walls, r, c, nr, nc)) continue;
      visited[idx] = 1;
      parent[idx] = curIdx;
      if (isGoalCell(player, nr, nc, size)) {
        const path: Cell[] = [];
        let trace = idx;
        while (trace !== -1) {
          path.push({ row: Math.floor(trace / size), col: trace % size });
          trace = parent[trace];
        }
        path.reverse();
        return path;
      }
      queueR[tail] = nr;
      queueC[tail] = nc;
      tail++;
    }
  }

  return [];
}

/**
 * Returns all legal pawn destination cells for the given player, including straight and diagonal jumps
 * across any adjacent opponent pawn.
 */
export function getLegalMoves(state: GameState, player: PlayerId = state.turn): Cell[] {
  if (state.winner !== null) return [];

  const { size, pawns, walls } = state;
  const me = pawns[player];
  if (!me) return [];

  const occupied = (r: number, c: number) =>
    pawns.some((p, idx) => idx !== player && p.row === r && p.col === c);

  const seen = new Set<string>();
  const moves: Cell[] = [];
  const pushMove = (r: number, c: number) => {
    const k = `${r},${c}`;
    if (seen.has(k) || occupied(r, c)) return;
    seen.add(k);
    moves.push({ row: r, col: c });
  };

  const dirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  for (const [dr, dc] of dirs) {
    const nr = me.row + dr;
    const nc = me.col + dc;
    if (!inBounds(nr, nc, size)) continue;
    if (isBlockedByWalls(walls, me.row, me.col, nr, nc)) continue;

    if (occupied(nr, nc)) {
      const jr = nr + dr;
      const jc = nc + dc;
      if (inBounds(jr, jc, size) && !isBlockedByWalls(walls, nr, nc, jr, jc) && !occupied(jr, jc)) {
        pushMove(jr, jc);
      } else {
        const sideDirs = dr !== 0 ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
        for (const [sdr, sdc] of sideDirs) {
          const sr = nr + sdr;
          const sc = nc + sdc;
          if (inBounds(sr, sc, size) && !isBlockedByWalls(walls, nr, nc, sr, sc) && !occupied(sr, sc)) {
            pushMove(sr, sc);
          }
        }
      }
    } else {
      pushMove(nr, nc);
    }
  }

  return moves;
}

export function validateWall(
  state: GameState,
  row: number,
  col: number,
  orientation: WallOrientation,
  player: PlayerId = state.turn,
): WallValidationResult {
  if (state.winner !== null) {
    return { valid: false, reason: 'game_over' };
  }
  if (state.turn !== player) {
    return { valid: false, reason: 'not_turn' };
  }
  if ((state.wallsLeft[player] ?? 0) <= 0) {
    return { valid: false, reason: 'no_walls' };
  }

  const geo = checkWallGeometry(state.walls, row, col, orientation, state.size);
  if (!geo.valid) return geo;

  const candidate: Wall = { row, col, orientation, owner: player };
  for (const p of getActivePlayers(state)) {
    if (shortestPathLength(state, p, candidate) === Infinity) {
      return { valid: false, reason: 'blocks_path' };
    }
  }

  return { valid: true };
}

export function applyAction(
  state: GameState,
  action: GameAction,
  player: PlayerId = state.turn,
): { ok: true; state: GameState } | { ok: false; reason: string } {
  if (state.winner !== null) {
    return { ok: false, reason: 'Game is already over.' };
  }
  if (state.turn !== player) {
    return { ok: false, reason: 'It is not your turn.' };
  }

  const count = getPlayerCount(state);

  const elim = state.eliminated ?? [];
  const nextActive = (from: PlayerId): PlayerId => {
    for (let step = 1; step <= count; step++) {
      const cand = ((from + step) % count) as PlayerId;
      if (!elim.includes(cand)) return cand;
    }
    return nextPlayer(from, count);
  };

  if (action.type === 'move') {
    const legal = getLegalMoves(state, player);
    const found = legal.some((m) => m.row === action.row && m.col === action.col);
    if (!found) {
      return { ok: false, reason: 'Illegal move.' };
    }
    const next = cloneState(state);
    next.pawns[player] = { row: action.row, col: action.col };
    next.lastAction = { type: 'move', row: action.row, col: action.col, player };
    next.moveCount += 1;
    if (isGoalCell(player, action.row, action.col, next.size)) {
      next.winner = player;
      next.winReason = 'goal';
    } else {
      next.turn = nextActive(player);
    }
    return { ok: true, state: next };
  }

  if (action.type === 'wall') {
    const check = validateWall(state, action.row, action.col, action.orientation, player);
    if (!check.valid) {
      const messages: Record<string, string> = {
        no_walls: 'No walls remaining.',
        out_of_bounds: 'Wall is out of bounds.',
        overlap: 'Wall overlaps another wall.',
        crossing: 'Wall crosses another wall.',
        blocks_path: 'Wall cannot completely trap a player.',
        not_turn: 'It is not your turn.',
        game_over: 'Game is already over.',
      };
      return { ok: false, reason: messages[check.reason ?? ''] ?? 'Illegal wall placement.' };
    }
    const next = cloneState(state);
    next.walls.push({
      row: action.row,
      col: action.col,
      orientation: action.orientation,
      owner: player,
    });
    next.wallsLeft[player] -= 1;
    next.lastAction = {
      type: 'wall',
      row: action.row,
      col: action.col,
      orientation: action.orientation,
      player,
    };
    next.moveCount += 1;
    next.turn = nextActive(player);
    return { ok: true, state: next };
  }

  return { ok: false, reason: 'Unknown action.' };
}
