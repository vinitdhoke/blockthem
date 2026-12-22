import { escapeHtml, type AppState } from '../game/store';
import { renderHomeScreen } from './HomeScreen';

export function renderLobbyScreen(state: AppState): string {
  if (state.queued) {
    return `
      <main class="home-screen">
        <div class="card">
          <div class="card-header">
            <h2>Searching Online…</h2>
          </div>
          <div class="lobby-status">
            <div style="font-weight: 700; color: var(--p2);">Matching random opponent…</div>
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
          <h2>Personal Room</h2>
          <span style="font-size: 0.78rem; font-weight: 700; color: var(--ink-muted);">${room.seats.length}/${room.maxPlayers}</span>
        </div>

        <div class="lobby-status">
          <div class="lobby-code">${room.code}</div>
          <button class="btn" id="lobby-copy">Copy Code</button>
        </div>

        <div class="room-players">
          ${room.seats
            .map(
              (s, idx) => `
              <div class="room-player-row">
                <span class="room-player-left">
                  <span class="player-dot p${idx}"></span>
                  <span>${escapeHtml(s.avatar)} ${escapeHtml(s.name)}</span>
                </span>
                <span style="font-size: 0.72rem; color: var(--ink-muted);">
                  ${s.playerId === room.hostPlayerId ? 'Host' : 'Joined'}
                </span>
              </div>`,
            )
            .join('')}
        </div>

        <div style="display: flex; gap: 8px;">
          <button class="btn" style="flex: 1;" id="lobby-cancel">Leave</button>
          ${
            isHost
              ? `<button class="btn btn-primary" style="flex: 1;" id="lobby-start" ${canStart ? '' : 'disabled'}>Start</button>`
              : `<button class="btn" style="flex: 1;" disabled>${canStart ? 'Waiting for Host' : 'Need 2+ Players'}</button>`
          }
        </div>
      </div>
    </main>
  `;
}
