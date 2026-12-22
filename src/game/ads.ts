/**
 * Adsterra Native Banner — Full-Screen Post-Game Interstitial
 *
 * Rules:
 * - First 5 minutes of gameplay: NO ads shown.
 * - After 5 minutes: shown in a full-screen interstitial overlay after every game ends,
 *   with a clean 5-second countdown to Continue / Close.
 */
export const ADSTERRA_CONFIG = {
  enabled: true,
  scriptUrl: 'https://bauval.org/21/538d463563e563e0b7a8a90d057afc22',
  containerId: 'container-538d463563e563e0b7a8a90d057afc22',
  countdownSeconds: 5,
};

const GRACE_PERIOD_MS = 5 * 60 * 1000; // 5 minutes ad-free
const FIRST_PLAY_KEY = 'blockthem_first_play_ts';

let memoryFirstPlayTs: number | null = null;

function getFirstPlayTs(): number | null {
  if (memoryFirstPlayTs !== null) return memoryFirstPlayTs;
  try {
    const raw = sessionStorage.getItem(FIRST_PLAY_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        memoryFirstPlayTs = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

/** Call when the user starts their first match to begin the 5-minute ad-free window. */
export function markGameplayStarted(): void {
  if (getFirstPlayTs() !== null) return;
  const now = Date.now();
  memoryFirstPlayTs = now;
  try {
    sessionStorage.setItem(FIRST_PLAY_KEY, String(now));
  } catch {
    // ignore storage errors
  }
}

export function getAdGraceRemainingMs(): number {
  const start = getFirstPlayTs();
  if (start === null) return GRACE_PERIOD_MS;
  return Math.max(0, GRACE_PERIOD_MS - (Date.now() - start));
}

export function shouldShowEndGameAd(): boolean {
  return ADSTERRA_CONFIG.enabled && getAdGraceRemainingMs() === 0;
}

/** Mounts the Adsterra Native Banner script into the full-screen interstitial container. */
export function mountAdsterraInterstitial(container: HTMLElement | null): void {
  if (!container || !ADSTERRA_CONFIG.enabled) return;

  container.innerHTML = '';
  const adDiv = document.createElement('div');
  adDiv.id = ADSTERRA_CONFIG.containerId;
  container.appendChild(adDiv);

  const script = document.createElement('script');
  script.async = true;
  script.setAttribute('fetchpriority', 'high');
  script.setAttribute('data-cfasync', 'false');
  script.src = ADSTERRA_CONFIG.scriptUrl;
  container.appendChild(script);
}
