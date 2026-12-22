/**
 * Adsterra Script — Sandboxed Full-Screen Post-Game Interstitial
 *
 * The script runs inside a dedicated iframe so it can ONLY execute while the
 * post-game ad overlay is open — closing the overlay destroys the iframe and
 * prevents popunder listeners from leaking into gameplay or the home screen.
 */
export const ADSTERRA_CONFIG = {
  enabled: true,
  scriptUrl: 'https://abscloud.org/1/59cd39c5c9a056950be63512d835c6ad',
  countdownSeconds: 0, // immediate close button for easy testing
};

const GRACE_PERIOD_MS = 0; // Set to 5 * 60 * 1000 to re-enable 5-minute grace period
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
  if (GRACE_PERIOD_MS <= 0) return 0;
  const start = getFirstPlayTs();
  if (start === null) return GRACE_PERIOD_MS;
  return Math.max(0, GRACE_PERIOD_MS - (Date.now() - start));
}

export function shouldShowEndGameAd(): boolean {
  return ADSTERRA_CONFIG.enabled && getAdGraceRemainingMs() === 0;
}

/**
 * Mounts the Adsterra script inside an isolated iframe so closing the
 * post-game overlay completely removes all listeners and prevents popunders elsewhere.
 */
export function mountAdsterraInterstitial(container: HTMLElement | null): void {
  if (!container || !ADSTERRA_CONFIG.enabled) return;

  container.innerHTML = '';
  const iframe = document.createElement('iframe');
  iframe.style.width = '100%';
  iframe.style.height = '100%';
  iframe.style.border = '0';
  iframe.style.minHeight = '320px';
  iframe.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms',
  );
  iframe.srcdoc = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <style>
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #fffdf8;
        font-family: system-ui, -apple-system, sans-serif;
        color: #84654e;
      }
    </style>
  </head>
  <body>
    <script data-cfasync="false" src="${ADSTERRA_CONFIG.scriptUrl}"></script>
  </body>
</html>`;

  container.appendChild(iframe);
}
