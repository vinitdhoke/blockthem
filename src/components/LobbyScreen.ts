import { escapeHtml, type AppState } from '../game/store';
import { renderAvatarBadge } from './Avatar';
import { renderHomeScreen } from './HomeScreen';

export function renderLobbyScreen(state: AppState): string {
  if (state.queued) {
    return `
      <main class="home-screen">
        <div class="card">
          <div class="card-header">
            <h2>Searching…</h2>
          </div>
          <div class="lobby-status">
            <div class="pulse-label">⚡ Finding a challenger…</div>
          </div>
          <button class="btn" id="lobby-cancel">Cancel</button>
        </div>
      </main>
    `;
  }

  const room = state.room;
  if (!room) return renderHomeScreen(state);

  const isHost = room.hostPlayerId === state.profile.playerId;
  const canStart = room.seats.length >= 2;

  return `
    <main class="home-screen">
      <div class="card">
        <div class="card-header">
          <h2>🏠 Personal Room</h2>
          <span class="pill-count">${room.seats.length}/${room.maxPlayers}</span>
        </div>

        <div class="lobby-status">
          <div class="lobby-code">${room.code}</div>
          <div style="display: flex; gap: 8px; justify-content: center;">
            <button class="btn btn-cream" id="lobby-copy">Copy Code</button>
            <button class="btn btn-teal" id="lobby-share">🔗 Share Link</button>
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
          <button class="btn" style="flex: 1;" id="lobby-cancel">Leave</button>
          ${
            isHost
              ? `<button class="btn btn-green" style="flex: 1;" id="lobby-start" ${canStart ? '' : 'disabled'}>Start! 🚀</button>`
              : `<button class="btn" style="flex: 1;" disabled>${canStart ? 'Waiting…' : 'Need 2+'}</button>`
          }
        </div>
      </div>
    </main>
  `;
}
