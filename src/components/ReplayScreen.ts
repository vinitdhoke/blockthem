import { PLAYER_COLORS } from '../game/constants';
import { buildReplayStateAt } from '../game/replays';
import { escapeHtml, type AppState } from '../game/store';
import { buildBoardSVG } from './Board';
import { buildLogoSVG } from './Logo';

export function renderReplayScreen(state: AppState): string {
  const replay = state.activeReplay;
  if (!replay) return '';

  const total = replay.steps.length;
  const idx = Math.max(0, Math.min(state.replayIndex, total));
  const boardState = buildReplayStateAt(replay, idx);
  const currentStep = idx > 0 ? replay.steps[idx - 1] : null;

  const stepLabel = currentStep
    ? currentStep.action.type === 'move'
      ? `P${currentStep.player + 1} moved to (${currentStep.action.row + 1}, ${currentStep.action.col + 1})`
      : `P${currentStep.player + 1} placed ${currentStep.action.orientation === 'h' ? 'horizontal' : 'vertical'} wall`
    : 'Starting position';

  const badgeColor = currentStep ? (PLAYER_COLORS[currentStep.player] ?? 'var(--p1)') : 'var(--walnut)';

  // Build a lightweight AppState snapshot for reusing buildBoardSVG cleanly
  const viewState: AppState = {
    ...state,
    mode: 'bots',
    mySeat: 0,
    showHint: false,
    game: boardState,
  };

  return `
    <header class="topbar">
      <button class="brand" id="replay-back" title="Back">
        <span class="brand-mark">${buildLogoSVG(18)}</span>
        <span class="brand-name">${escapeHtml(replay.title)}</span>
      </button>
      <div class="top-actions">
        <button class="icon-btn" id="replay-share" title="Share link (no DB)" aria-label="Share replay">🔗</button>
        <button class="icon-btn" id="replay-export" title="Download JSON" aria-label="Download JSON">⬇️</button>
      </div>
    </header>

    <main class="game-shell replay-shell">
      <div class="replay-step-bar">
        <span class="replay-step-dot" style="background: ${badgeColor};"></span>
        <span class="replay-step-text">${escapeHtml(stepLabel)}</span>
        <span class="replay-step-count">${idx} / ${total}</span>
      </div>

      <div class="board-frame">
        ${buildBoardSVG(viewState, false)}
      </div>

      <section class="replay-controls" aria-label="Replay controls">
        <button class="btn btn-cream replay-nav-btn" id="replay-prev" ${idx <= 0 ? 'disabled' : ''}>◀ Prev</button>
        <button class="btn btn-cream replay-home-btn" id="replay-exit">Done</button>
        <button class="btn btn-teal replay-nav-btn" id="replay-next" ${idx >= total ? 'disabled' : ''}>Next ▶</button>
      </section>
    </main>
  `;
}
