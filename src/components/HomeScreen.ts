import { escapeHtml, type AppState } from '../game/store';
import { renderAvatarBadge } from './Avatar';
import { buildLogoSVG } from './Logo';

export function renderHomeScreen(state: AppState): string {
  return `
    <div class="candy-bg-shapes" aria-hidden="true">
      <span class="bg-orb orb-1"></span>
      <span class="bg-orb orb-2"></span>
      <span class="bg-orb orb-3"></span>
    </div>
    <main class="home-screen">
      <div class="home-logo-block">
        <div class="home-logo">${buildLogoSVG(42)}</div>
        <h1 class="home-title">Blockade</h1>
      </div>

      <div class="home-primary-actions">
        <button class="btn btn-teal home-btn-lg" id="home-play-online">⚡ Play Online</button>
        <button class="btn btn-terracotta home-btn-lg" id="home-play-bots">🤖 Play with Bots</button>
        <button class="btn btn-cream home-btn-sm" id="home-personal-room">🏠 Personal Room</button>
      </div>

      <nav class="home-nav-row" aria-label="Menu">
        <button class="nav-pill" id="home-leaderboard">🏆 Leaderboard</button>
        <button class="nav-pill" id="home-profile">${renderAvatarBadge(state.profile.avatar, 'sm')} ${escapeHtml(state.profile.name)}</button>
        <button class="nav-pill" id="home-settings">⚙️ Settings</button>
      </nav>
    </main>
  `;
}
