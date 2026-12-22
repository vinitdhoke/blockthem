import { PLAYER_COLORS, TURN_CLOCK_MS } from '../game/constants';
import { getPlayerCount } from '../game/engine';
import { isMuted } from '../game/sound';
import { escapeHtml, formatClock, type AppState } from '../game/store';
import type { PlayerId } from '../game/types';
import { buildBoardSVG } from './Board';
import { buildLogoSVG } from './Logo';

function renderWinOverlay(state: AppState): string {
  const winner = state.game.winner!;
  const mySeat = state.mode === 'online' ? state.mySeat : 0;
  const didWin = mySeat !== null && winner === mySeat;
  const color = PLAYER_COLORS[winner] ?? 'var(--p1)';

  const reasonMap: Record<string, string> = {
    goal: 'Reached the finish line',
    resign: 'By resignation',
    timeout: 'Out of time',
    disconnect: 'Opponent disconnected',
  };
  const reasonLabel = reasonMap[state.game.winReason ?? 'goal'] ?? '';

  return `
    <div class="overlay">
      <div class="card win-banner">
        <div class="win-dot" style="background: ${color};"></div>
        <h2 style="margin: 0; font-size: 1.55rem; letter-spacing: -0.02em; color: ${didWin ? 'var(--ok)' : 'var(--bad)'};">
          ${didWin ? 'You Won!' : 'You Lost'}
        </h2>
        <div style="font-size: 0.85rem; color: var(--ink-muted); font-weight: 600;">
          ${reasonLabel}
        </div>
        <div style="display: flex; gap: 10px; width: 100%; margin-top: 6px;">
          <button class="btn" style="flex: 1;" id="btn-win-home">Home</button>
          <button class="btn btn-primary" style="flex: 1;" id="btn-rematch">${state.mode === 'online' ? 'Rematch' : 'Play Again'}</button>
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

  return `
    <header class="topbar">
      <button class="brand" id="btn-home" title="Home">
        <span class="brand-mark">${buildLogoSVG(16)}</span>
        <span class="brand-name">Blockade</span>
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
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                </svg>
                ${state.unreadChat ? '<span class="badge-dot"></span>' : ''}
              </button>`
            : ''
        }
        <button class="icon-btn${state.showHint ? ' active' : ''}" id="btn-hint" title="Hint" aria-label="Toggle hint">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 2-2.5 2.5-2.5 4.5" />
            <circle cx="12" cy="17" r=".6" fill="currentColor" />
          </svg>
        </button>
        <button class="icon-btn" id="btn-sound" title="Sound" aria-label="Toggle sound">
          ${
            isMuted()
              ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`
              : `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/></svg>`
          }
        </button>
      </div>
    </header>

    <main class="game-shell">
      <section class="hud-bar" aria-label="Players">
        ${chips}
      </section>

      ${dcSeat ? `<div class="reconnect-banner" id="reconnect-banner">${escapeHtml(dcSeat.name)} left — ${dcSecs}s to rejoin</div>` : ''}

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
        <div class="dock-actions">
          ${game.winner === null ? `<button class="btn btn-danger" id="btn-resign">Resign</button>` : ''}
          <button class="btn" id="btn-restart">${state.mode === 'online' ? 'Leave' : 'New'}</button>
        </div>
      </section>
    </main>

    ${game.winner !== null ? renderWinOverlay(state) : ''}
  `;
}
