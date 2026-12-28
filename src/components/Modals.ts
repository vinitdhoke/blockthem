import { ADSTERRA_CONFIG } from '../game/ads';
import { AVATAR_BG, AVATARS, PAWN_PIECES, QUICK_CHATS, QUICK_EMOJIS, WALL_SKINS } from '../game/constants';
import { getLevelForRating } from '../game/rating';
import { isIOSDevice } from '../game/prompts';
import { isMuted } from '../game/sound';
import { capitalize, escapeHtml, type AppState } from '../game/store';
import type { AIDifficulty } from '../game/types';
import { renderAvatarBadge } from './Avatar';

export function renderModal(state: AppState): string {
  switch (state.modal) {
    case 'bots':
      return renderBotsModal(state);
    case 'personal':
      return renderPersonalRoomModal(state);
    case 'leaderboard':
      return renderLeaderboardModal(state);
    case 'profile':
      return renderProfileModal(state);
    case 'settings':
      return renderSettingsModal(state);
    case 'chat':
      return renderChatModal(state);
    case 'install':
      return renderInstallModal(state);
    case 'invite':
      return renderInviteModal();
    case 'resign':
      return renderResignModal();
    case 'replays':
      return renderReplaysModal(state);
    case 'ad':
      return renderAdInterstitialModal();
    default:
      return '';
  }
}

function renderBotsModal(state: AppState): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>🤖 Play with Bots</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <span class="section-label">How many bots?</span>
        <div class="count-row">
          ${([1, 2, 3] as const)
            .map(
              (n) =>
                `<button class="count-btn${state.botCount === n ? ' active' : ''}" data-bot-count="${n}">${n} ${n === 1 ? 'Bot' : 'Bots'}</button>`,
            )
            .join('')}
        </div>
        <span class="section-label">Difficulty</span>
        <div class="diff-row">
          ${(['easy', 'medium', 'hard'] as AIDifficulty[])
            .map(
              (d) =>
                `<button class="diff-btn${state.difficulty === d ? ' active' : ''}" data-diff="${d}">${capitalize(d)}</button>`,
            )
            .join('')}
        </div>
        <button class="btn btn-green home-btn-lg" id="bots-start">Start Game! 🚀</button>
      </div>
    </div>
  `;
}

function renderPersonalRoomModal(state: AppState): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>🏠 Personal Room</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <button class="btn btn-terracotta home-btn-lg" id="personal-create">Create Room</button>
        <div class="divider"></div>
        <span class="section-label">Join with Code</span>
        <div class="join-row">
          <input class="code-input" id="input-room-code" maxlength="6" placeholder="CODE" value="${escapeHtml(state.joinInput)}" />
          <button class="btn btn-teal" id="personal-join">Join</button>
        </div>
      </div>
    </div>
  `;
}

function renderLeaderboardModal(state: AppState): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>🏆 Leaderboard</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        ${
          state.leaderboardLoading
            ? `<div class="empty-state">Loading live standings…</div>`
            : state.leaderboard.length === 0
              ? `<div class="empty-state">No online matches yet — play one to claim #1!</div>`
              : `<div class="lb-list">
                  ${state.leaderboard
                    .map(
                      (e) => `<div class="lb-row">
                        <span class="lb-left">
                          <span class="lb-rank">#${e.rank}</span>
                          ${renderAvatarBadge(e.avatar, 'sm')}
                          <span>${escapeHtml(e.name)}</span>
                        </span>
                        <span class="lb-stats">${typeof e.rating === 'number' ? e.rating : 600}</span>
                      </div>`,
                    )
                    .join('')}
                </div>`
        }
        <button class="btn btn-cream" id="lb-refresh">🔄 Refresh</button>
      </div>
    </div>
  `;
}

function renderProfileModal(state: AppState): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>✨ Profile</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div class="profile-preview" style="flex-direction: column; align-items: center; gap: 8px;">
          ${renderAvatarBadge(state.profile.avatar, 'lg')}
          <div class="home-level-chip" style="border-color: ${getLevelForRating(state.profile.rating).color}; color: ${getLevelForRating(state.profile.rating).color};">
            ${getLevelForRating(state.profile.rating).label} · ${state.profile.rating}
          </div>
        </div>
        <span class="section-label">Display Name</span>
        <input class="text-input" id="profile-name" maxlength="20" value="${escapeHtml(state.profile.name)}" placeholder="Your name" />
        <span class="section-label">Pick Avatar</span>
        <div class="avatar-grid">
          ${AVATARS.map(
            (a) =>
              `<button class="avatar-btn${state.profile.avatar === a ? ' active' : ''}" data-avatar="${a}" style="background:${AVATAR_BG[a] ?? '#FFE3CC'};">${a}</button>`,
          ).join('')}
        </div>
        <span class="section-label">Pick Orb / Flag Piece</span>
        <div class="piece-grid">
          ${PAWN_PIECES.map(
            (p) =>
              `<button class="piece-btn${(state.profile.piece || 'orb') === p.id ? ' active' : ''}" data-piece="${p.id}" title="${p.label}">
                <span class="piece-disc">${p.icon ? p.icon : '<span class="piece-orb-core"></span>'}</span>
                <span class="piece-label">${p.label}</span>
              </button>`,
          ).join('')}
        </div>
        <span class="section-label">Custom Wall Style</span>
        <div class="wall-skin-grid">
          ${WALL_SKINS.map(
            (s) =>
              `<button class="wall-skin-btn${(state.profile.wallSkin || 'owner') === s.id ? ' active' : ''}" data-wall-skin="${s.id}" title="${s.label}">
                <span class="wall-skin-bar" style="background: ${s.preview};"></span>
                <span class="piece-label">${s.label}</span>
              </button>`,
          ).join('')}
        </div>
        <button class="btn btn-chess-primary home-btn-lg" id="profile-save">Save Profile</button>
      </div>
    </div>
  `;
}

function renderSettingsModal(state: AppState): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>⚙️ Settings</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div class="setting-row">
          <span>🔊 Sound & Pops</span>
          <button class="btn ${isMuted() ? '' : 'btn-green'}" id="set-sound">${isMuted() ? 'Off' : 'On'}</button>
        </div>
        <div class="setting-row">
          <span>💡 Path Hint</span>
          <button class="btn ${state.showHint ? 'btn-teal' : ''}" id="set-hint">${state.showHint ? 'On' : 'Off'}</button>
        </div>
        <span class="section-label">Default Bot Difficulty</span>
        <div class="diff-row">
          ${(['easy', 'medium', 'hard'] as AIDifficulty[])
            .map(
              (d) =>
                `<button class="diff-btn${state.difficulty === d ? ' active' : ''}" data-set-diff="${d}">${capitalize(d)}</button>`,
            )
            .join('')}
        </div>
      </div>
    </div>
  `;
}

function renderChatModal(state: AppState): string {
  const mySeat = state.mode === 'online' ? state.mySeat : 0;
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>💬 Chat</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div class="chat-messages" id="chat-list">
          ${
            state.chatMessages.length === 0
              ? `<div class="empty-state" style="padding: 16px;">Chat vanishes when the game ends ✨</div>`
              : state.chatMessages
                  .map(
                    (m) => `<div class="chat-msg${m.seat === mySeat ? ' mine' : ''}">
                      <span class="chat-msg-meta">${renderAvatarBadge(m.avatar, 'sm')} ${escapeHtml(m.name)}</span>
                      <span>${escapeHtml(m.text)}</span>
                    </div>`,
                  )
                  .join('')
          }
        </div>
        <div class="quick-emoji-row">
          ${QUICK_EMOJIS.map(
            (em) =>
              `<button class="emoji-chip" data-quick-chat="${em}" aria-label="${em}">${em}</button>`,
          ).join('')}
        </div>
        <div class="quick-chat-row">
          ${QUICK_CHATS.map(
            (q) =>
              `<button class="quick-chip" data-quick-chat="${escapeHtml(q)}">${escapeHtml(q)}</button>`,
          ).join('')}
        </div>
      </div>
    </div>
  `;
}

function renderInstallModal(state: AppState): string {
  const ios = isIOSDevice();
  const showNativeBtn = state.canNativeInstall && !ios;

  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>📲 Install BlockWall</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div class="empty-state" style="padding: 4px 0;">
          Add BlockWall to your home screen for instant, full-screen play!
        </div>
        ${
          showNativeBtn
            ? `<button class="btn btn-green home-btn-lg" id="install-popup-btn">Install Now</button>`
            : ios
              ? `<div class="setting-row">
                  <span>1. Open in <strong>Safari</strong> &amp; tap <strong>Share</strong> (□↑)</span>
                </div>
                <div class="setting-row">
                  <span>2. Scroll &amp; tap <strong>Add to Home Screen</strong></span>
                </div>
                <div class="setting-row">
                  <span>3. Tap <strong>Add</strong> in the top-right corner</span>
                </div>
                <button class="btn btn-green home-btn-lg" id="modal-close-done">Got it!</button>`
              : `<div class="setting-row">
                  <span>1. Tap browser <strong>Menu (⋮)</strong> or <strong>Share</strong></span>
                </div>
                <div class="setting-row">
                  <span>2. Tap <strong>Add to Home Screen</strong></span>
                </div>
                <button class="btn btn-green home-btn-lg" id="install-popup-btn">Install Now</button>`
        }
      </div>
    </div>
  `;
}

function renderInviteModal(): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>🤝 Invite Friends</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div class="empty-state" style="padding: 4px 0;">
          Having fun? Challenge your friends to beat your rating!
        </div>
        <button class="btn btn-teal home-btn-lg" id="invite-popup-btn">Share with Friends</button>
        <button class="btn btn-cream" id="modal-close-done">Maybe Later</button>
      </div>
    </div>
  `;
}

function renderResignModal(): string {
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>Resign Game?</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        <div class="empty-state" style="padding: 4px 0;">
          Are you sure you want to resign? You will lose this match.
        </div>
        <div style="display: flex; gap: 10px;">
          <button class="btn btn-cream" style="flex: 1;" id="modal-close-done">Cancel</button>
          <button class="btn btn-danger" style="flex: 1;" id="resign-confirm-btn">Yes, Resign</button>
        </div>
      </div>
    </div>
  `;
}

function renderReplaysModal(state: AppState): string {
  const list = state.savedReplays;
  return `
    <div class="overlay" data-close-modal="1">
      <div class="card">
        <div class="card-header">
          <h2>🎞️ Saved Games</h2>
          <button class="icon-btn" id="modal-close" aria-label="Close">✕</button>
        </div>
        ${
          list.length === 0
            ? `<div class="empty-state">No saved games yet.<br/>Tap the red dot during a game to record moves locally!</div>`
            : `<div class="replay-list">
                ${list
                  .map((r) => {
                    const dt = new Date(r.createdAt).toLocaleDateString(undefined, {
                      month: 'short',
                      day: 'numeric',
                    });
                    return `<div class="replay-row">
                      <button class="replay-open-btn" data-replay-open="${escapeHtml(r.id)}">
                        <span class="replay-row-title">${escapeHtml(r.title)}</span>
                        <span class="replay-row-meta">${r.steps.length} moves · ${dt}</span>
                      </button>
                      <button class="icon-btn replay-mini-btn" data-replay-share="${escapeHtml(r.id)}" title="Share link">🔗</button>
                      <button class="icon-btn replay-mini-btn" data-replay-delete="${escapeHtml(r.id)}" title="Delete">🗑️</button>
                    </div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>
    </div>
  `;
}

function renderAdInterstitialModal(): string {
  const wait = ADSTERRA_CONFIG.countdownSeconds;
  return `
    <div class="ad-fullscreen-overlay" role="dialog" aria-label="Sponsored advertisement">
      <div class="ad-fullscreen-header">
        <span class="ad-sponsored-pill">Sponsored</span>
        <button class="btn btn-cream ad-close-btn" id="ad-continue-btn" ${wait > 0 ? 'disabled' : ''}>
          ${wait > 0 ? `Close in ${wait}s` : 'Close ✕'}
        </button>
      </div>
      <div class="ad-fullscreen-body" id="adsterra-interstitial-mount"></div>
    </div>
  `;
}
