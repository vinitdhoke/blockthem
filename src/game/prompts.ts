const GAMES_FINISHED_KEY = 'blockthem_games_finished_v1';
const LAST_INVITE_PROMPT_GAME_KEY = 'blockthem_last_invite_prompt_game_v1';

const INITIAL_INVITE_AT_GAME = 5;
const INVITE_COOLDOWN_GAMES = 10;

export function incrementGamesFinished(): number {
  let count = 0;
  try {
    const raw = localStorage.getItem(GAMES_FINISHED_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) count = parsed;
    }
  } catch {
    // ignore
  }
  const next = count + 1;
  try {
    localStorage.setItem(GAMES_FINISHED_KEY, String(next));
  } catch {
    // ignore
  }
  return next;
}

function getLastInvitePromptGame(): number | null {
  try {
    const raw = localStorage.getItem(LAST_INVITE_PROMPT_GAME_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function setLastInvitePromptGame(gameNum: number): void {
  try {
    localStorage.setItem(LAST_INVITE_PROMPT_GAME_KEY, String(gameNum));
  } catch {
    // ignore
  }
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * Determines which post-game growth popup (if any) to show after game `#gameCount`.
 * - Not installed: always show 'install' prompt (with iOS guide fallback).
 * - Already installed: show 'invite' initially at game 5, then not again for 10 games (5, 15, 25, ...).
 */
export function resolvePostGamePopup(isInstalled: boolean, gameCount: number): 'install' | 'invite' | null {
  if (!isInstalled) {
    return 'install';
  }

  if (gameCount < INITIAL_INVITE_AT_GAME) {
    return null;
  }

  const lastShown = getLastInvitePromptGame();
  if (lastShown === null || gameCount - lastShown >= INVITE_COOLDOWN_GAMES) {
    setLastInvitePromptGame(gameCount);
    return 'invite';
  }

  return null;
}
