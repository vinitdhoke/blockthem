/**
 * Adsterra Ads — Sandboxed Full-Screen Post-Game Interstitial
 *
 * Renders the Native Banner visibly inside an isolated iframe and loads the
 * popunder script in the same sandboxed iframe so it only responds to real
 * user clicks while the post-game overlay is open. Closing the overlay
 * destroys the iframe and removes all listeners immediately.
 */
export const ADSTERRA_CONFIG = {
  enabled: true,
  nativeBanner: {
    scriptUrl: 'https://bauval.org/21/538d463563e563e0b7a8a90d057afc22',
    containerId: 'container-538d463563e563e0b7a8a90d057afc22',
  },
  popunder: {
    scriptUrl: 'https://abscloud.org/1/59cd39c5c9a056950be63512d835c6ad',
  },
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
 * Mounts both the Native Banner and Popunder inside an isolated iframe so
 * closing the post-game overlay destroys all listeners immediately.
 */
export function mountAdsterraInterstitial(container: HTMLElement | null): void {
  if (!container || !ADSTERRA_CONFIG.enabled) return;

  const { nativeBanner, popunder } = ADSTERRA_CONFIG;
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
      #${nativeBanner.containerId} {
        width: 100%;
        min-height: 250px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
    </style>
  </head>
  <body>
    <script async fetchpriority="high" data-cfasync="false" src="${nativeBanner.scriptUrl}"></script>
    <div id="${nativeBanner.containerId}"></div>
    <script data-cfasync="false" src="${popunder.scriptUrl}"></script>
  </body>
</html>`;

  container.appendChild(iframe);
}
