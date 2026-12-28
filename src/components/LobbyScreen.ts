import { getLevelForRating } from '../game/rating';
import { escapeHtml, type AppState } from '../game/store';
import { renderAvatarBadge } from './Avatar';
import { renderHomeScreen } from './HomeScreen';

export function renderLobbyScreen(state: AppState): string {
  if (state.queued) {
    const lvl = getLevelForRating(state.profile.rating);
    return `
      <div class="chess-bg-grid" aria-hidden="true"></div>
      <main class="home-screen">
        <div class="card searching-card">
          <div class="radar-wrap" aria-hidden="true">
            <span class="radar-ring r1"></span>
            <span class="radar-ring r2"></span>
            <span class="radar-ring r3"></span>
            <div class="radar-center">${renderAvatarBadge(state.profile.avatar, 'lg')}</div>
          </div>
          <h2 class="searching-title">Searching for Opponent…</h2>
          <div class="searching-meta">
            <span class="searching-name">${escapeHtml(state.profile.name)}</span>
            <span class="rating-pill" style="background: ${lvl.color};">${state.profile.rating}</span>
          </div>
          <div class="searching-sub">${lvl.label} tier · Prioritizing real players</div>
          <button class="btn btn-chess-secondary" style="width: 100%; margin-top: 6px;" id="lobby-cancel">Cancel</button>
        </div>
      </main>
    `;
  }

  const room = state.room;
  if (!room) return renderHomeScreen(state);

  const isHost = room.hostPlayerId === state.profile.playerId;
  const canStart = room.seats.length >= 2;

  return `
    <div class="chess-bg-grid" aria-hidden="true"></div>
    <main class="home-screen">
      <div class="card">
        <div class="card-header">
          <h2>🤝 Private Room</h2>
          <span class="pill-count">${room.seats.length}/${room.maxPlayers}</span>
        </div>

        <div class="lobby-status">
          <div class="lobby-code">${room.code}</div>
          <div style="display: flex; gap: 8px; justify-content: center;">
            <button class="btn btn-chess-secondary" id="lobby-copy">Copy Code</button>
            <button class="btn btn-chess-primary" id="lobby-share">🔗 Share Link</button>
          </div>
        </div>

        <div class="room-players">
          ${room.seats
            .map(
              (s, idx) => `
              <div class="room-player-row">
                <span class="room-player-left">
                  <span class="player-dot p${idx}"></span>
                  ${renderAvatarBadge(s.avatar, 'sm')}
                  <span>${escapeHtml(s.name)}</span>
                </span>
                <span class="host-tag">
                  ${s.playerId === room.hostPlayerId ? '👑 Host' : 'Ready'}
                </span>
              </div>`,
            )
            .join('')}
        </div>

        <div style="display: flex; gap: 10px;">
          <button class="btn btn-chess-secondary" style="flex: 1;" id="lobby-cancel">Leave</button>
          ${
            isHost
              ? `<button class="btn btn-chess-primary" style="flex: 1;" id="lobby-start" ${canStart ? '' : 'disabled'}>Start Match</button>`
              : `<button class="btn btn-chess-secondary" style="flex: 1;" disabled>${canStart ? 'Waiting…' : 'Need 2+'}</button>`
          }
        </div>
      </div>
    </main>
  `;
}
