/**
 * Adsterra Monetization Hook
 *
 * Rule:
 * - First 5 minutes of gameplay: NO ads shown.
 * - After 5 minutes: show an ad slot on every game end screen.
 *
 * To activate Adsterra later:
 * 1. Set `enabled: true`
 * 2. Paste your `invokeScriptUrl` and `zoneKey` (or `directLinkUrl`) from Adsterra dashboard.
 */
export const ADSTERRA_CONFIG = {
  enabled: false,
  invokeScriptUrl: '', // e.g. 'https://www.highperformanceformat.com/<ZONE_KEY>/invoke.js'
  zoneKey: '',         // e.g. '<ZONE_KEY>'
  width: 300,
  height: 250,
};

const GRACE_PERIOD_MS = 5 * 60 * 1000; // 5 minutes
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
  return getAdGraceRemainingMs() === 0;
}

/** Mounts the Adsterra ad tag inside `container` once ADSTERRA_CONFIG is configured. */
export function mountAdsterraSlot(container: HTMLElement | null): void {
  if (!container) return;
  if (!shouldShowEndGameAd()) return;
  if (!ADSTERRA_CONFIG.enabled || !ADSTERRA_CONFIG.invokeScriptUrl || !ADSTERRA_CONFIG.zoneKey) {
    return;
  }

  container.innerHTML = '';
  const optionsScript = document.createElement('script');
  optionsScript.type = 'text/javascript';
  optionsScript.text = `atOptions = {
    'key': '${ADSTERRA_CONFIG.zoneKey}',
    'format': 'iframe',
    'height': ${ADSTERRA_CONFIG.height},
    'width': ${ADSTERRA_CONFIG.width},
    'params': {}
  };`;

  const invokeScript = document.createElement('script');
  invokeScript.type = 'text/javascript';
  invokeScript.src = ADSTERRA_CONFIG.invokeScriptUrl;
  invokeScript.async = true;

  container.appendChild(optionsScript);
  container.appendChild(invokeScript);
}
