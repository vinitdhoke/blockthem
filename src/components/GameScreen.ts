import { PLAYER_COLORS, TURN_CLOCK_MS } from '../game/constants';
import { getPlayerCount } from '../game/engine';
import { getLevelForRating } from '../game/rating';
import { isMuted } from '../game/sound';
import { escapeHtml, formatClock, type AppState } from '../game/store';
import type { PlayerId } from '../game/types';
import { renderAvatarBadge } from './Avatar';
import { buildBoardSVG } from './Board';
import { buildLogoSVG } from './Logo';

function buildConfetti(): string {
  const colors = ['#81b64c', '#ff6b57', '#22c1d6', '#f5a623', '#a86cf0', '#ffffff'];
  return `<div class="confetti-burst" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => {
    const angle = (i / 18) * 360;
    const dist = 70 + (i % 3) * 34;
    const dx = Math.round(Math.cos((angle * Math.PI) / 180) * dist);
    const dy = Math.round(Math.sin((angle * Math.PI) / 180) * dist - 18);
    const color = colors[i % colors.length];
    return `<span class="confetti-piece" style="--dx:${dx}px;--dy:${dy}px;background:${color};animation-delay:${(i % 4) * 0.03}s;"></span>`;
  }).join('')}</div>`;
}

function renderWinOverlay(state: AppState): string {
  const winner = state.game.winner!;
  const mySeat = state.mode === 'online' ? state.mySeat : 0;
  const didWin = mySeat !== null && winner === mySeat;
  const color = didWin ? '#81b64c' : (PLAYER_COLORS[winner] ?? '#e04f4f');

  const reasonMap: Record<string, string> = {
    goal: 'Reached the finish line!',
    resign: 'By resignation',
    timeout: 'Out of time!',
    disconnect: 'Opponent disconnected',
  };
  const reasonLabel = reasonMap[state.game.winReason ?? 'goal'] ?? '';

  const ratingDelta = state.lastRatingDelta;
  const ratingBadge =
    ratingDelta !== null
      ? `<div class="rating-delta ${ratingDelta >= 0 ? 'up' : 'down'}">${ratingDelta >= 0 ? `+${ratingDelta}` : ratingDelta} · ${state.profile.rating} (${getLevelForRating(state.profile.rating).label})</div>`
      : '';

  const oppName = state.matchedOpponent
    ? `${state.matchedOpponent.flag ? `${state.matchedOpponent.flag} ` : ''}${state.matchedOpponent.name}`
    : 'Opponent';

  return `
    <div class="overlay">
      <div class="card win-banner">
        ${didWin ? buildConfetti() : ''}
        <div class="win-dot" style="background: ${color};">${didWin ? '🏆' : '😔'}</div>
        <h2 class="win-title ${didWin ? 'victory' : 'defeat'}">
          ${didWin ? 'Victory!' : 'Defeat'}
        </h2>
        ${ratingBadge}
        <div class="win-reason">${reasonLabel}</div>
        ${
          state.opponentWantsRematch
            ? `<div class="rematch-invite-pill">🔁 ${escapeHtml(oppName)} wants a rematch!</div>`
            : ''
        }
        <div style="display: flex; gap: 10px; width: 100%; margin-top: 6px;">
          <button class="btn btn-chess-secondary" style="flex: 1;" id="btn-win-home">Home</button>
          <button class="btn btn-chess-primary" style="flex: 1;" id="btn-rematch">${state.opponentWantsRematch ? 'Accept Rematch' : state.mode === 'online' ? 'Rematch' : 'Play Again'}</button>
        </div>
      </div>
    </div>
  `;
}

function renderPlayerBar(
  avatar: string,
  displayName: string,
  rating: number | null,
  seat: PlayerId,
  wallsLeft: number,
  clockMs: number,
  active: boolean,
  elim: boolean,
  reaction: string | null,
): string {
  const isLow = clockMs <= 20_000;
  const maxPips = 10;
  const filled = Math.max(0, Math.min(maxPips, wallsLeft));
  const pips = Array.from(
    { length: maxPips },
    (_, i) => `<span class="wall-pip p${seat}${i < filled ? ' on' : ''}"></span>`,
  ).join('');
  return `
    <div class="chess-player-bar p${seat}${active ? ' active' : ''}${elim ? ' eliminated' : ''}">
      <div class="chess-player-left">
        ${renderAvatarBadge(avatar, 'sm')}
        <div class="chess-player-meta">
          <div class="chess-player-name-row">
            <span class="chess-player-name">${escapeHtml(displayName)}</span>
            ${rating !== null ? `<span class="chess-elo">(${rating})</span>` : ''}
          </div>
          <div class="chess-player-sub">
            <span class="wall-pips" aria-label="${wallsLeft} walls left">${pips}</span>
            <span class="chess-walls-num">${wallsLeft}</span>
          </div>
        </div>
        ${reaction ? `<div class="reaction-bubble" id="opp-reaction">${escapeHtml(reaction)}</div>` : ''}
      </div>
      <div class="chess-clock${active ? ' ticking' : ''}${isLow ? ' low' : ''}" data-timer-seat="${seat}">
        ${formatClock(clockMs)}
      </div>
    </div>
  `;
}

export function renderGameScreen(state: AppState, myTurn: boolean): string {
  const { game } = state;
  const pCount = getPlayerCount(game);
  const canDragWall = myTurn && (game.wallsLeft[game.turn] ?? 0) > 0;
  const elim = game.eliminated ?? [];
  const mySeat = (state.mode === 'online' ? (state.mySeat ?? 0) : 0) as PlayerId;
  const oppSeat = (mySeat === 0 ? 1 : 0) as PlayerId;

  const dcSeat =
    state.mode === 'online'
      ? state.room?.seats.find((s) => !s.connected && s.reconnectDeadline !== null)
      : null;
  const dcSecs = dcSeat?.reconnectDeadline
    ? Math.max(0, Math.ceil((dcSeat.reconnectDeadline - Date.now()) / 1000))
    : 0;

  // Opponent display details (country flag + name + rating for matched online players)
  let oppName = 'Opponent';
  let oppAvatar = '🤖';
  let oppRating: number | null = null;
  if (state.mode === 'online' && state.matchedOpponent) {
    oppName = `${state.matchedOpponent.flag ? `${state.matchedOpponent.flag} ` : ''}${state.matchedOpponent.name}`;
    oppAvatar = state.matchedOpponent.avatar;
    oppRating = state.matchedOpponent.rating;
  } else if (state.mode === 'online' && state.room) {
    const found = state.room.seats.find((s) => s.seat !== mySeat);
    if (found) {
      oppName = found.name;
      oppAvatar = found.avatar;
      oppRating = found.rating ?? state.profile.rating;
    }
  } else {
    oppName = state.botCount > 1 ? `Bot (${state.difficulty})` : `Bot (${state.difficulty})`;
  }

  const is2P = pCount === 2;
  const topBarHtml = is2P
    ? renderPlayerBar(
        oppAvatar,
        oppName,
        oppRating,
        oppSeat,
        game.wallsLeft[oppSeat] ?? 0,
        state.timers[oppSeat] ?? TURN_CLOCK_MS,
        game.winner === null && game.turn === oppSeat,
        elim.includes(oppSeat),
        state.opponentReaction,
      )
    : `<section class="hud-bar" aria-label="Players">
        ${Array.from({ length: pCount }, (_, i) => {
          const p = i as PlayerId;
          const ms = state.timers[p] ?? TURN_CLOCK_MS;
          return `
            <div class="player-chip p${p}${game.winner === null && game.turn === p ? ' active' : ''}${elim.includes(p) ? ' eliminated' : ''}">
              <span class="player-dot p${p}"></span>
              <span class="chip-walls"><span class="wall-icon"></span>${game.wallsLeft[p] ?? 0}</span>
              <span class="chip-timer${ms <= 20_000 ? ' low' : ''}" data-timer-seat="${p}">${formatClock(ms)}</span>
            </div>
          `;
        }).join('')}
      </section>`;

  const bottomBarHtml = is2P
    ? renderPlayerBar(
        state.profile.avatar,
        state.profile.name,
        state.mode === 'online' ? state.profile.rating : null,
        mySeat,
        game.wallsLeft[mySeat] ?? 0,
        state.timers[mySeat] ?? TURN_CLOCK_MS,
        game.winner === null && game.turn === mySeat,
        elim.includes(mySeat),
        null,
      )
    : '';

  const myWallsLeft = game.wallsLeft[mySeat] ?? 0;

  return `
    <div class="chess-bg-grid" aria-hidden="true"></div>
    <header class="topbar">
      <button class="brand" id="btn-home" title="Home">
        <span class="brand-mark">${buildLogoSVG(18)}</span>
        <span class="brand-name">BlockWall</span>
      </button>
      <div class="top-actions">
        ${
          state.mode === 'online' && state.room
            ? `<button class="room-chip" id="btn-copy-code">${state.room.code}</button>`
            : ''
        }
        ${
          game.winner === null
            ? `<button class="icon-btn${state.modal === 'chat' ? ' active' : ''}" id="btn-chat" title="Chat" aria-label="Chat">
                💬
                ${state.unreadChat ? '<span class="badge-dot"></span>' : ''}
              </button>`
            : ''
        }
        <button class="icon-btn${state.isRecording ? ' recording' : ''}" id="btn-record" title="${state.isRecording ? 'Save recorded steps' : 'Record game steps'}" aria-label="Record game steps">
          ${state.isRecording ? `<span class="rec-dot"></span><span class="rec-time">REC</span>` : '<span class="rec-idle-dot"></span>'}
        </button>
        <button class="icon-btn${state.showHint ? ' active' : ''}" id="btn-hint" title="Hint" aria-label="Toggle hint">
          💡
        </button>
        <button class="icon-btn" id="btn-sound" title="Sound" aria-label="Toggle sound">
          ${isMuted() ? '🔇' : '🔊'}
        </button>
      </div>
    </header>

    <main class="game-shell chess-game-shell">
      ${topBarHtml}

      ${dcSeat ? `<div class="reconnect-banner" id="reconnect-banner">⏱️ ${escapeHtml(dcSeat.name)} left — ${dcSecs}s to rejoin</div>` : ''}

      <div class="board-frame chess-board-frame">
        ${buildBoardSVG(state, myTurn)}
      </div>

      ${bottomBarHtml}

      <section class="wall-dock chess-dock" aria-label="Drag walls onto board">
        <div class="wall-handles">
          <div class="wall-handle${canDragWall ? '' : ' disabled'}" id="drag-wall-h" title="Drag horizontal wall">
            <span class="handle-bar h"></span>
          </div>
          <div class="wall-handle${canDragWall ? '' : ' disabled'}" id="drag-wall-v" title="Drag vertical wall">
            <span class="handle-bar v"></span>
          </div>
        </div>
        <div class="dock-wall-count" title="Your remaining walls">
          <span class="wall-icon"></span>
          <span>${myWallsLeft}</span>
        </div>
        <div class="dock-actions">
          ${game.winner === null ? `<button class="btn btn-danger" id="btn-resign">Resign</button>` : ''}
        </div>
      </section>
    </main>

    ${game.winner !== null ? renderWinOverlay(state) : ''}
  `;
}
