/**
 * Adsterra Ads — Production Pacing & Sandboxed Full-Screen Post-Game Interstitial
 *
 * Rules:
 * - First 5 minutes of gameplay: NO ads shown.
 * - Cooldown: at least 2 minutes between post-game ads.
 * - Daily cap: max 6 full-screen ads per user per day (keeps eCPM healthy).
 * - Popunder cap: max 1 popunder per session (later overlays show Native Banner only).
 * - Countdown: 5 seconds before Close unlocks.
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
  countdownSeconds: 5,
};

const GRACE_PERIOD_MS = 5 * 60 * 1000; // 5 minutes ad-free
const COOLDOWN_MS = 2 * 60 * 1000;     // 2 minutes between ads
const MAX_ADS_PER_DAY = 6;
const MAX_POPUNDERS_PER_SESSION = 1;

const FIRST_PLAY_KEY = 'blockthem_first_play_ts';
const LAST_AD_KEY = 'blockthem_last_ad_ts';
const DAILY_ADS_KEY = 'blockthem_daily_ads_v1';
const SESSION_POPUNDERS_KEY = 'blockthem_session_popunders';

let memoryFirstPlayTs: number | null = null;
let memoryLastAdTs: number | null = null;
let memorySessionPopunders = 0;

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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

function getLastAdTs(): number {
  if (memoryLastAdTs !== null) return memoryLastAdTs;
  try {
    const raw = localStorage.getItem(LAST_AD_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        memoryLastAdTs = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

function getDailyAdCount(): number {
  try {
    const raw = localStorage.getItem(DAILY_ADS_KEY);
    if (!raw) return 0;
    const data = JSON.parse(raw) as { day?: string; count?: number };
    if (data.day === todayKey() && typeof data.count === 'number') {
      return data.count;
    }
  } catch {
    // ignore storage errors
  }
  return 0;
}

function getSessionPopunderCount(): number {
  try {
    const raw = sessionStorage.getItem(SESSION_POPUNDERS_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed) && parsed >= 0) {
        memorySessionPopunders = Math.max(memorySessionPopunders, parsed);
      }
    }
  } catch {
    // ignore storage errors
  }
  return memorySessionPopunders;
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
  const start = getFirstPlayTs();
  if (start === null) return GRACE_PERIOD_MS;
  return Math.max(0, GRACE_PERIOD_MS - (Date.now() - start));
}

export function shouldShowEndGameAd(): boolean {
  if (!ADSTERRA_CONFIG.enabled) return false;
  if (getAdGraceRemainingMs() > 0) return false;
  if (getDailyAdCount() >= MAX_ADS_PER_DAY) return false;
  if (Date.now() - getLastAdTs() < COOLDOWN_MS) return false;
  return true;
}

function recordAdShown(includedPopunder: boolean): void {
  const now = Date.now();
  memoryLastAdTs = now;
  try {
    localStorage.setItem(LAST_AD_KEY, String(now));
    localStorage.setItem(
      DAILY_ADS_KEY,
      JSON.stringify({ day: todayKey(), count: getDailyAdCount() + 1 }),
    );
  } catch {
    // ignore storage errors
  }
  if (includedPopunder) {
    memorySessionPopunders = getSessionPopunderCount() + 1;
    try {
      sessionStorage.setItem(SESSION_POPUNDERS_KEY, String(memorySessionPopunders));
    } catch {
      // ignore storage errors
    }
  }
}

/**
 * Mounts the Native Banner (and up to 1 Popunder per session) inside an isolated iframe
 * so closing the post-game overlay destroys all listeners immediately.
 */
export function mountAdsterraInterstitial(container: HTMLElement | null): void {
  if (!container || !ADSTERRA_CONFIG.enabled) return;

  const { nativeBanner, popunder } = ADSTERRA_CONFIG;
  const includePopunder = getSessionPopunderCount() < MAX_POPUNDERS_PER_SESSION;
  recordAdShown(includePopunder);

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
    ${includePopunder ? `<script data-cfasync="false" src="${popunder.scriptUrl}"></script>` : ''}
  </body>
</html>`;

  container.appendChild(iframe);
}
