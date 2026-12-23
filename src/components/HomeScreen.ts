import { getLevelForRating } from '../game/rating';
import { escapeHtml, type AppState } from '../game/store';
import { renderAvatarBadge } from './Avatar';
import { buildLogoSVG } from './Logo';

export function renderHomeScreen(state: AppState): string {
  const lvl = getLevelForRating(state.profile.rating);

  return `
    <div class="candy-bg-shapes" aria-hidden="true">
      <span class="bg-orb orb-1"></span>
      <span class="bg-orb orb-2"></span>
      <span class="bg-orb orb-3"></span>
    </div>
    <header class="home-topbar">
      <button class="nav-pill" id="home-profile" title="Profile" aria-label="Profile">
        ${renderAvatarBadge(state.profile.avatar, 'sm')}
        <span>${escapeHtml(state.profile.name)}</span>
        <span class="rating-pill" style="background: ${lvl.color};">${state.profile.rating}</span>
      </button>
      <div class="top-actions">
        <button class="icon-btn" id="home-replays" title="Saved Games" aria-label="Saved Games">🎞️</button>
        <button class="icon-btn" id="home-leaderboard" title="Leaderboard" aria-label="Leaderboard">🏆</button>
        <button class="icon-btn" id="home-settings" title="Settings" aria-label="Settings">⚙️</button>
      </div>
    </header>
    <main class="home-screen">
      <div class="home-logo-block">
        <div class="home-logo">${buildLogoSVG(42)}</div>
        <h1 class="home-title">Blockthem</h1>
        <div class="home-level-chip" style="border-color: ${lvl.color}; color: ${lvl.color};">
          ${lvl.label} · ${state.profile.rating}
        </div>
      </div>

      <div class="home-primary-actions">
        <button class="btn btn-teal home-btn-lg" id="home-play-online">⚡ Play Online</button>
        <button class="btn btn-terracotta home-btn-lg" id="home-play-bots">🤖 Play with Bots</button>
        <button class="btn btn-cream home-btn-sm" id="home-personal-room">🏠 Personal Room</button>
        <div class="home-sub-actions">
          <button class="nav-pill" id="home-invite">🤝 Invite Friends</button>
          ${
            state.isInstalled
              ? ''
              : `<button class="nav-pill" id="home-install">📲 Install</button>`
          }
        </div>
      </div>
    </main>
    <footer class="home-version" aria-label="App version">v${__APP_VERSION__} · ${__GIT_SHA__}</footer>
  `;
}
