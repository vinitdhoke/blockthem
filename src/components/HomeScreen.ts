import { getLevelForRating } from '../game/rating';
import { escapeHtml, type AppState } from '../game/store';
import { renderAvatarBadge } from './Avatar';
import { buildLogoSVG } from './Logo';

export function renderHomeScreen(state: AppState): string {
  const lvl = getLevelForRating(state.profile.rating);

  return `
    <div class="chess-bg-grid" aria-hidden="true"></div>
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

    <main class="home-screen chess-home">
      <div class="home-logo-block">
        <div class="home-logo chess-orb-logo">${buildLogoSVG(44)}</div>
        <h1 class="home-title">BlockWall</h1>
        <div class="home-level-chip" style="border-color: ${lvl.color}; color: ${lvl.color};">
          ${lvl.label} · ${state.profile.rating}
        </div>
      </div>

      <div class="home-primary-actions chess-menu">
        <button class="btn btn-chess-primary chess-action-card" id="home-play-online">
          <span class="action-icon">⚡</span>
          <span class="action-text">
            <strong>Play Online</strong>
            <small>Ranked 1v1 · Real players first</small>
          </span>
        </button>

        <button class="btn btn-chess-secondary chess-action-card" id="home-play-bots">
          <span class="action-icon">🤖</span>
          <span class="action-text">
            <strong>Play vs Bots</strong>
            <small>Practice 2–4P · Custom level</small>
          </span>
        </button>

        <button class="btn btn-chess-secondary chess-action-card" id="home-personal-room">
          <span class="action-icon">🤝</span>
          <span class="action-text">
            <strong>Play with Friends</strong>
            <small>Create or join a private room</small>
          </span>
        </button>

        <div class="home-sub-actions">
          <button class="nav-pill" id="home-invite">📤 Invite</button>
          <a
            class="nav-pill"
            href="intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.guardian.child;end"
          >🛡️ Open Guardian</a>
          ${
            state.isInstalled
              ? ''
              : `<button class="nav-pill" id="home-install">📲 Install App</button>`
          }
        </div>
      </div>
    </main>
    <footer class="home-version" aria-label="App version">v${__APP_VERSION__} · ${__GIT_SHA__}</footer>
  `;
}
