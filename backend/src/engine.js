export const BOARD_SIZE = 9;

export function getPlayerCount(state) {
  return state.pawns.length;
}

export function getStartingWalls(playerCount) {
  if (playerCount <= 2) return 10;
  if (playerCount === 3) return 7;
  return 5;
}

export function isGoalCell(player, row, col, size = BOARD_SIZE) {
  switch (player) {
    case 0:
      return row === 0;
    case 1:
      return row === size - 1;
    case 2:
      return col === size - 1;
    case 3:
      return col === 0;
    default:
      return false;
  }
}

export function getActivePlayers(state) {
  const active = [];
  const count = getPlayerCount(state);
  const elim = state.eliminated || [];
  for (let i = 0; i < count; i++) {
    if (!elim.includes(i)) active.push(i);
  }
  return active;
}

export function nextActivePlayer(state, fromPlayer) {
  const count = getPlayerCount(state);
  const elim = state.eliminated || [];
  for (let step = 1; step <= count; step++) {
    const candidate = (fromPlayer + step) % count;
    if (!elim.includes(candidate)) return candidate;
  }
  return fromPlayer;
}

export function createInitialState(playerCount = 2) {
  const count = Math.max(2, Math.min(4, playerCount));
  const wallsPerPlayer = getStartingWalls(count);

  const startingPawns = [
    { row: BOARD_SIZE - 1, col: 4 },
    { row: 0, col: 4 },
    { row: 4, col: 0 },
    { row: 4, col: BOARD_SIZE - 1 },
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

export function cloneState(state) {
  return {
    size: state.size,
    pawns: state.pawns.map((p) => ({ row: p.row, col: p.col })),
    wallsLeft: [...state.wallsLeft],
    walls: state.walls.map((w) => ({ ...w })),
    turn: state.turn,
    winner: state.winner,
    winReason: state.winReason ?? null,
    eliminated: [...(state.eliminated || [])],
    lastAction: state.lastAction ? { ...state.lastAction } : null,
    moveCount: state.moveCount,
  };
}

function inBounds(row, col, size) {
  return row >= 0 && row < size && col >= 0 && col < size;
}

export function isBlockedByWalls(walls, r1, c1, r2, c2) {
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

function checkWallGeometry(walls, row, col, orientation, size) {
  if (
    !Number.isInteger(row) ||
    !Number.isInteger(col) ||
    (orientation !== 'h' && orientation !== 'v') ||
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

export function shortestPathLength(state, player, extraWall) {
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

export function getLegalMoves(state, player = state.turn) {
  if (state.winner !== null) return [];
  const { size, pawns, walls } = state;
  const me = pawns[player];
  if (!me) return [];
  const elim = state.eliminated || [];

  const occupied = (r, c) =>
    pawns.some((p, idx) => idx !== player && !elim.includes(idx) && p.row === r && p.col === c);

  const seen = new Set();
  const moves = [];
  const pushMove = (r, c) => {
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

export function validateWall(state, row, col, orientation, player = state.turn) {
  if (state.winner !== null) return { valid: false, reason: 'game_over' };
  if (state.turn !== player) return { valid: false, reason: 'not_turn' };
  if ((state.wallsLeft[player] ?? 0) <= 0) return { valid: false, reason: 'no_walls' };

  const geo = checkWallGeometry(state.walls, row, col, orientation, state.size);
  if (!geo.valid) return geo;

  const candidate = { row, col, orientation, owner: player };
  for (const activeP of getActivePlayers(state)) {
    if (shortestPathLength(state, activeP, candidate) === Infinity) {
      return { valid: false, reason: 'blocks_path' };
    }
  }

  return { valid: true };
}

export function eliminatePlayer(state, player, reason = 'resign') {
  if (state.winner !== null) return cloneState(state);
  const next = cloneState(state);
  if (!next.eliminated.includes(player)) {
    next.eliminated.push(player);
  }
  const active = getActivePlayers(next);
  if (active.length === 1) {
    next.winner = active[0];
    next.winReason = reason;
  } else if (next.turn === player && active.length > 0) {
    next.turn = nextActivePlayer(next, player);
  }
  return next;
}

export function applyAction(state, action, player = state.turn) {
  if (!action || typeof action !== 'object') {
    return { ok: false, reason: 'Invalid action payload.' };
  }
  if (state.winner !== null) return { ok: false, reason: 'Game is already over.' };
  if ((state.eliminated || []).includes(player)) {
    return { ok: false, reason: 'Player has been eliminated.' };
  }
  if (state.turn !== player) return { ok: false, reason: 'It is not your turn.' };

  if (action.type === 'move') {
    const legal = getLegalMoves(state, player);
    const found = legal.some((m) => m.row === action.row && m.col === action.col);
    if (!found) return { ok: false, reason: 'Illegal move.' };
    const next = cloneState(state);
    next.pawns[player] = { row: action.row, col: action.col };
    next.lastAction = { type: 'move', row: action.row, col: action.col, player };
    next.moveCount += 1;
    if (isGoalCell(player, action.row, action.col, next.size)) {
      next.winner = player;
      next.winReason = 'goal';
    } else {
      next.turn = nextActivePlayer(next, player);
    }
    return { ok: true, state: next };
  }

  if (action.type === 'wall') {
    const check = validateWall(state, action.row, action.col, action.orientation, player);
    if (!check.valid) {
      const messages = {
        no_walls: 'No walls remaining.',
        out_of_bounds: 'Wall is out of bounds.',
        overlap: 'Wall overlaps another wall.',
        crossing: 'Wall crosses another wall.',
        blocks_path: 'Wall cannot completely trap a player.',
        not_turn: 'It is not your turn.',
        game_over: 'Game is already over.',
      };
      return { ok: false, reason: messages[check.reason] ?? 'Illegal wall placement.' };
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
    next.turn = nextActivePlayer(next, player);
    return { ok: true, state: next };
  }

  return { ok: false, reason: 'Unknown action.' };
}
