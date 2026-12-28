import {
  BOARD_PX,
  CELL,
  FINISH_TILE_TINTS,
  GAP,
  LAST_MOVE_TINTS,
  LAST_WALL_TINTS,
  PAD,
  PLAYER_COLORS,
  PLAYER_LIGHTS,
  PLAYER_SOFTS,
  STEP,
  getPawnPieceIcon,
  getWallSkin,
} from '../game/constants';
import { BOARD_SIZE, findShortestPath, getLegalMoves, getPlayerCount } from '../game/engine';
import type { AppState } from '../game/store';
import type { PlayerId, WallOrientation } from '../game/types';

export function isBoardFlipped(state: Pick<AppState, 'mode' | 'mySeat' | 'game'>): boolean {
  return (
    state.mode === 'online' &&
    state.mySeat === 1 &&
    getPlayerCount(state.game) === 2
  );
}

export function wallRect(row: number, col: number, orientation: WallOrientation, flipped = false) {
  const dr = flipped ? BOARD_SIZE - 2 - row : row;
  const dc = flipped ? BOARD_SIZE - 2 - col : col;
  if (orientation === 'h') {
    return {
      x: PAD + dc * STEP,
      y: PAD + (dr + 1) * CELL + dr * GAP + 1,
      width: CELL * 2 + GAP,
      height: GAP - 2,
    };
  }
  return {
    x: PAD + (dc + 1) * CELL + dc * GAP + 1,
    y: PAD + dr * STEP,
    width: GAP - 2,
    height: CELL * 2 + GAP,
  };
}

export function buildBoardSVG(state: AppState, myTurn: boolean): string {
  const { game } = state;
  const flipped = isBoardFlipped(state);
  const toDisplay = (r: number, c: number) =>
    flipped ? { dr: BOARD_SIZE - 1 - r, dc: BOARD_SIZE - 1 - c } : { dr: r, dc: c };

  const legalMoves = myTurn ? getLegalMoves(game, game.turn) : [];
  const moveSet = new Set(legalMoves.map((m) => `${m.row},${m.col}`));
  const elim = game.eliminated ?? [];

  const hintPath =
    state.showHint && game.winner === null
      ? findShortestPath(
          game,
          state.mode === 'online' && state.mySeat !== null
            ? (state.mySeat as PlayerId)
            : game.turn,
        )
      : [];

  const parts: string[] = [];
  const pCount = getPlayerCount(game);

  // Outer finish edge bars (always keep current player's target finish edge at the TOP)
  const topBarColor = flipped ? 'var(--p2)' : 'var(--p1)';
  const bottomBarColor = flipped ? 'var(--p1)' : 'var(--p2)';
  parts.push(
    `<rect x="${PAD}" y="${PAD - 8}" width="${BOARD_PX - PAD * 2}" height="5" rx="2.5" fill="${topBarColor}" opacity="0.88" />`,
  );
  parts.push(
    `<rect x="${PAD}" y="${BOARD_PX - PAD + 3}" width="${BOARD_PX - PAD * 2}" height="5" rx="2.5" fill="${bottomBarColor}" opacity="0.88" />`,
  );
  if (pCount >= 3) {
    parts.push(
      `<rect x="${BOARD_PX - PAD + 3}" y="${PAD}" width="5" height="${BOARD_PX - PAD * 2}" rx="2.5" fill="var(--p3)" opacity="0.88" />`,
    );
  }
  if (pCount >= 4) {
    parts.push(
      `<rect x="${PAD - 8}" y="${PAD}" width="5" height="${BOARD_PX - PAD * 2}" rx="2.5" fill="var(--p4)" opacity="0.88" />`,
    );
  }

  // Tiles with distinct finish-row/column tinting
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const { dr, dc } = toDisplay(r, c);
      const x = PAD + dc * STEP;
      const y = PAD + dr * STEP;
      const isAlt = (r + c) % 2 === 1;
      const isTarget = moveSet.has(`${r},${c}`);
      const isLastMove =
        game.lastAction?.type === 'move' &&
        game.lastAction.row === r &&
        game.lastAction.col === c;

      let fill = isAlt ? 'var(--tile-alt)' : 'var(--tile-light)';
      if (isLastMove) {
        fill = LAST_MOVE_TINTS[game.lastAction!.player] ?? '#ebd4cd';
      }

      parts.push(
        `<rect class="tile${isTarget ? ' tile-move-target' : ''}" data-cell-row="${r}" data-cell-col="${c}" x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="8" fill="${fill}" stroke="#d9bc92" stroke-width="1.6" />`,
      );

      // Player finish place color overlays (canonical goal rows/cols)
      if (r === 0) {
        parts.push(
          `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="8" fill="${FINISH_TILE_TINTS[0]}" pointer-events="none" />`,
        );
      }
      if (r === BOARD_SIZE - 1) {
        parts.push(
          `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="8" fill="${FINISH_TILE_TINTS[1]}" pointer-events="none" />`,
        );
      }
      if (pCount >= 3 && c === BOARD_SIZE - 1) {
        parts.push(
          `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="8" fill="${FINISH_TILE_TINTS[2]}" pointer-events="none" />`,
        );
      }
      if (pCount >= 4 && c === 0) {
        parts.push(
          `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="8" fill="${FINISH_TILE_TINTS[3]}" pointer-events="none" />`,
        );
      }

      if (isTarget) {
        const ringColor = PLAYER_COLORS[game.turn] ?? 'var(--p1)';
        const softFill = PLAYER_SOFTS[game.turn] ?? 'var(--p1-soft)';
        parts.push(
          `<rect class="tile-move-target" data-cell-row="${r}" data-cell-col="${c}" x="${x + 2}" y="${y + 2}" width="${CELL - 4}" height="${CELL - 4}" rx="7" fill="${softFill}" stroke="${ringColor}" stroke-width="2" stroke-dasharray="4 3" />`,
        );
        parts.push(
          `<circle cx="${x + CELL / 2}" cy="${y + CELL / 2}" r="5.5" fill="${ringColor}" opacity="0.7" pointer-events="none" />`,
        );
      }
    }
  }

  // Shortest-path hint polyline
  if (hintPath.length > 1) {
    const pts = hintPath
      .map((cell) => {
        const { dr, dc } = toDisplay(cell.row, cell.col);
        return `${PAD + dc * STEP + CELL / 2},${PAD + dr * STEP + CELL / 2}`;
      })
      .join(' ');
    const hintPlayer =
      state.mode === 'online' && state.mySeat !== null ? state.mySeat : game.turn;
    const stroke = PLAYER_COLORS[hintPlayer] ?? 'var(--p1)';
    parts.push(
      `<polyline points="${pts}" fill="none" stroke="${stroke}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="6 7" opacity="0.52" pointer-events="none" />`,
    );
  }

  // Placed walls — supports DuoOrb-style custom wall skins!
  const skin = getWallSkin(state.profile.wallSkin);
  const mySeat = state.mode === 'online' ? (state.mySeat ?? 0) : 0;
  for (const w of game.walls) {
    const rect = wallRect(w.row, w.col, w.orientation, flipped);
    const isLast =
      game.lastAction?.type === 'wall' &&
      game.lastAction.row === w.row &&
      game.lastAction.col === w.col &&
      game.lastAction.orientation === w.orientation;

    const useCustomSkin = w.owner === mySeat && skin.id !== 'owner';
    let ownerFill: string = PLAYER_COLORS[w.owner] ?? '#81b64c';
    let ownerDark: string = LAST_WALL_TINTS[w.owner] ?? '#181714';
    let highlightCol = 'rgba(255,255,255,0.28)';

    if (useCustomSkin) {
      ownerDark = skin.stroke;
      highlightCol = skin.glow;
      switch (skin.id) {
        case 'neon': ownerFill = '#81b64c'; break;
        case 'steel': ownerFill = '#cbd5e1'; break;
        case 'gold': ownerFill = '#f5b430'; break;
        case 'lava': ownerFill = '#f05a28'; break;
        case 'ice': ownerFill = '#38bdf8'; break;
      }
    }

    parts.push(`<g class="wall-placed${isLast ? ' wall-new' : ''}">
      ${useCustomSkin ? `<rect x="${rect.x - 1.5}" y="${rect.y - 1.5}" width="${rect.width + 3}" height="${rect.height + 3}" rx="5" fill="${skin.glow}" opacity="0.4" />` : ''}
      <rect x="${rect.x}" y="${rect.y + 1.5}" width="${rect.width}" height="${rect.height}" rx="4" fill="${ownerDark}" />
      <rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${Math.max(4, rect.height - 1.5)}" rx="4" fill="${ownerFill}" stroke="${ownerDark}" stroke-width="${isLast ? '1.8' : '0.9'}" />
      <rect x="${rect.x + 2}" y="${rect.y + 1.3}" width="${Math.max(4, rect.width - 4)}" height="${Math.max(2, rect.height / 3.2)}" rx="2" fill="${highlightCol}" />
    </g>`);
  }

  // Pawns — sleek DuoOrb glowing 3D orbs with optional flags / geometric core icons
  const myPieceIcon = getPawnPieceIcon(state.profile.piece);

  for (let i = 0; i < pCount; i++) {
    const player = i as PlayerId;
    if (elim.includes(player)) continue;
    const pos = game.pawns[player];
    const { dr, dc } = toDisplay(pos.row, pos.col);
    const cx = PAD + dc * STEP + CELL / 2;
    const cy = PAD + dr * STEP + CELL / 2;
    const color = PLAYER_COLORS[player];
    const rim = PLAYER_LIGHTS[player];
    const isTurn = game.winner === null && game.turn === player;
    const isLoser = game.winner !== null && game.winner !== player;
    const pieceIcon = player === mySeat ? myPieceIcon : '';

    const destroyBurst = isLoser
      ? `<g class="pawn-destroy-burst" pointer-events="none">
          <circle r="16" fill="none" stroke="${color}" stroke-width="3" class="pawn-pop-ring" />
          ${Array.from({ length: 8 }, (_, k) => {
            const ang = (k / 8) * Math.PI * 2;
            const dx = Math.round(Math.cos(ang) * 20);
            const dy = Math.round(Math.sin(ang) * 20);
            return `<circle r="3.4" fill="${color}" class="pawn-shard" style="--sx:${dx}px;--sy:${dy}px;" />`;
          }).join('')}
        </g>`
      : '';

    parts.push(`<g class="pawn-group" style="transform: translate(${cx}px, ${cy}px);">
      <g class="${isLoser ? 'pawn-body-destroy' : ''}">
        ${isTurn ? `<circle r="22" fill="none" stroke="${color}" stroke-width="2.6" opacity="0.7" class="orb-turn-ring" />` : ''}
        <circle r="19" fill="${color}" opacity="${isTurn ? '0.22' : '0.1'}" />
        <circle cy="2.6" r="16.2" fill="rgba(0,0,0,0.45)" />
        <circle r="16.2" fill="${color}" stroke="#1c1b18" stroke-width="2.2" />
        <circle r="12.5" fill="none" stroke="${rim}" stroke-width="1.8" opacity="0.75" />
        <circle cx="-4.8" cy="-5.2" r="4.5" fill="rgba(255,255,255,0.42)" />
        ${
          pieceIcon
            ? `<text x="0" y="6" text-anchor="middle" font-size="16" class="pawn-piece-icon" fill="#ffffff" pointer-events="none">${pieceIcon}</text>`
            : `<circle r="5.5" fill="#ffffff" opacity="0.9" /><circle r="2.6" fill="${color}" />`
        }
      </g>
      ${destroyBurst}
    </g>`);
  }

  return `<svg class="board-svg" viewBox="0 0 ${BOARD_PX} ${BOARD_PX}" role="img" aria-label="BlockWall board">${parts.join('')}</svg>`;
}
