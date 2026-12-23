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
  const colors = ['#FF6B57', '#1FB6C4', '#FFB430', '#946AE8', '#33C774', '#FF7EB6'];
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
  const color = PLAYER_COLORS[winner] ?? 'var(--p1)';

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

  return `
    <div class="overlay">
      <div class="card win-banner">
        ${didWin ? buildConfetti() : ''}
        <div class="win-dot" style="background: ${color};">${didWin ? '🏆' : '💔'}</div>
        <h2 class="win-title ${didWin ? 'victory' : 'defeat'}">
          ${didWin ? 'You Won!' : 'You Lost'}
        </h2>
        ${ratingBadge}
        <div class="win-reason">${reasonLabel}</div>
        <div style="display: flex; gap: 10px; width: 100%; margin-top: 6px;">
          <button class="btn" style="flex: 1;" id="btn-win-home">Home</button>
          <button class="btn btn-green" style="flex: 1;" id="btn-rematch">${state.mode === 'online' ? 'Rematch!' : 'Play Again!'}</button>
        </div>
      </div>
    </div>
  `;
}

export function renderGameScreen(state: AppState, myTurn: boolean): string {
  const { game } = state;
  const pCount = getPlayerCount(game);
  const canDragWall = myTurn && (game.wallsLeft[game.turn] ?? 0) > 0;
  const elim = game.eliminated ?? [];

  const dcSeat =
    state.mode === 'online'
      ? state.room?.seats.find((s) => !s.connected && s.reconnectDeadline !== null)
      : null;
  const dcSecs = dcSeat?.reconnectDeadline
    ? Math.max(0, Math.ceil((dcSeat.reconnectDeadline - Date.now()) / 1000))
    : 0;

  const chips = Array.from({ length: pCount }, (_, i) => {
    const p = i as PlayerId;
    const ms = state.timers[p] ?? TURN_CLOCK_MS;
    const isLow = ms <= 20_000;
    const isElim = elim.includes(p);
    return `
      <div class="player-chip p${p}${game.winner === null && game.turn === p ? ' active' : ''}${isElim ? ' eliminated' : ''}">
        <span class="player-dot p${p}"></span>
        <span class="chip-walls">
          <span class="wall-icon"></span>
          ${game.wallsLeft[p] ?? 0}
        </span>
        <span class="chip-timer${isLow ? ' low' : ''}" data-timer-seat="${p}">${formatClock(ms)}</span>
      </div>
    `;
  }).join('');

  const mySeat = state.mode === 'online' ? (state.mySeat ?? 0) : 0;
  const myWallsLeft = game.wallsLeft[mySeat] ?? 0;

  // In matched online games (real or seamless 3s fallback), show player names & ratings like Chess.com
  const onlinePlayersBanner = (() => {
    if (state.mode !== 'online') return '';
    if (state.room && state.room.seats.length === 2) {
      const oppSeat = state.room.seats.find((s) => s.seat !== mySeat);
      if (!oppSeat) return '';
      const oppRating = oppSeat.rating ?? state.profile.rating;
      return `<div class="match-vs-bar">
        <span class="vs-player">${renderAvatarBadge(state.profile.avatar, 'sm')} ${escapeHtml(state.profile.name)} <span class="vs-elo">${state.profile.rating}</span></span>
        <span class="vs-tag">vs</span>
        <span class="vs-player">${renderAvatarBadge(oppSeat.avatar, 'sm')} ${escapeHtml(oppSeat.name)} <span class="vs-elo">${oppRating}</span></span>
      </div>`;
    }
    if (state.matchedOpponent) {
      const opp = state.matchedOpponent;
      return `<div class="match-vs-bar">
        <span class="vs-player">${renderAvatarBadge(state.profile.avatar, 'sm')} ${escapeHtml(state.profile.name)} <span class="vs-elo">${state.profile.rating}</span></span>
        <span class="vs-tag">vs</span>
        <span class="vs-player">${renderAvatarBadge(opp.avatar, 'sm')} ${escapeHtml(opp.name)} <span class="vs-elo">${opp.rating}</span></span>
      </div>`;
    }
    return '';
  })();

  return `
    <header class="topbar">
      <button class="brand" id="btn-home" title="Home">
        <span class="brand-mark">${buildLogoSVG(18)}</span>
        <span class="brand-name">Blockthem</span>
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
        <button class="icon-btn${state.isRecording ? ' recording' : ''}" id="btn-record" title="${state.isRecording ? 'Stop recording' : 'Record gameplay'}" aria-label="Record gameplay">
          ${state.isRecording ? `<span class="rec-dot"></span><span class="rec-time">${formatClock(state.recordSeconds * 1000)}</span>` : '<span class="rec-idle-dot"></span>'}
        </button>
        <button class="icon-btn${state.showHint ? ' active' : ''}" id="btn-hint" title="Hint" aria-label="Toggle hint">
          💡
        </button>
        <button class="icon-btn" id="btn-sound" title="Sound" aria-label="Toggle sound">
          ${isMuted() ? '🔇' : '🔊'}
        </button>
      </div>
    </header>

    <main class="game-shell">
      ${onlinePlayersBanner}
      <section class="hud-bar" aria-label="Players">
        ${chips}
      </section>

      ${dcSeat ? `<div class="reconnect-banner" id="reconnect-banner">⏱️ ${escapeHtml(dcSeat.name)} left — ${dcSecs}s to rejoin</div>` : ''}

      <div class="board-frame">
        ${buildBoardSVG(state, myTurn)}
      </div>

      <section class="wall-dock" aria-label="Drag walls onto board">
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
