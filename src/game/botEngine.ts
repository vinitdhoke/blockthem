import { chooseAIMove } from './ai';
import { shortestPathLength } from './engine';
import type { AIDifficulty, GameAction, GameState, LeaderboardEntry, PlayerId } from './types';

/**
 * Standalone Human-Like Bot Engine for Blockthem.
 * Designed as an isolated, self-contained module so it can be tuned,
 * swapped, or ported directly into an Android/Capacitor app anytime.
 *
 * Matchmaking ALWAYS prioritizes real online players first; this engine
 * only steps in if no real opponent joins within the search timeout.
 */

export interface CountryBotIdentity {
  name: string;
  country: string;
  flag: string;
  language: string;
  avatar: string;
}

export interface BotReaction {
  text: string;
  delayMs: number;
}

export interface BotTierConfig {
  label: string;
  minRating: number;
  maxRating: number;
  difficulty: AIDifficulty;
  thinkBaseMs: number;
  thinkSpreadMs: number;
  wallPauseBonusMs: number;
  mistakeChance: number; // Occasional human-like suboptimal move
  emojiChance: number;
  rematchChance: number;
}

/**
 * Chess.com-style rating tiers mapped to bot behavior.
 */
export const BOT_TIERS: readonly BotTierConfig[] = [
  {
    label: 'Beginner',
    minRating: 100,
    maxRating: 399,
    difficulty: 'easy',
    thinkBaseMs: 900,
    thinkSpreadMs: 1100,
    wallPauseBonusMs: 700,
    mistakeChance: 0.28,
    emojiChance: 0.32,
    rematchChance: 0.65,
  },
  {
    label: 'Casual',
    minRating: 400,
    maxRating: 699,
    difficulty: 'easy',
    thinkBaseMs: 850,
    thinkSpreadMs: 1200,
    wallPauseBonusMs: 900,
    mistakeChance: 0.16,
    emojiChance: 0.36,
    rematchChance: 0.62,
  },
  {
    label: 'Intermediate',
    minRating: 700,
    maxRating: 999,
    difficulty: 'medium',
    thinkBaseMs: 950,
    thinkSpreadMs: 1350,
    wallPauseBonusMs: 1200,
    mistakeChance: 0.08,
    emojiChance: 0.38,
    rematchChance: 0.58,
  },
  {
    label: 'Club Player',
    minRating: 1000,
    maxRating: 1299,
    difficulty: 'medium',
    thinkBaseMs: 1050,
    thinkSpreadMs: 1450,
    wallPauseBonusMs: 1400,
    mistakeChance: 0.04,
    emojiChance: 0.34,
    rematchChance: 0.55,
  },
  {
    label: 'Expert',
    minRating: 1300,
    maxRating: 1599,
    difficulty: 'hard',
    thinkBaseMs: 1100,
    thinkSpreadMs: 1600,
    wallPauseBonusMs: 1650,
    mistakeChance: 0.02,
    emojiChance: 0.3,
    rematchChance: 0.52,
  },
  {
    label: 'Master',
    minRating: 1600,
    maxRating: 1999,
    difficulty: 'hard',
    thinkBaseMs: 1200,
    thinkSpreadMs: 1800,
    wallPauseBonusMs: 1900,
    mistakeChance: 0.01,
    emojiChance: 0.25,
    rematchChance: 0.48,
  },
  {
    label: 'Grandmaster',
    minRating: 2000,
    maxRating: 3500,
    difficulty: 'hard',
    thinkBaseMs: 1300,
    thinkSpreadMs: 1900,
    wallPauseBonusMs: 2100,
    mistakeChance: 0,
    emojiChance: 0.22,
    rematchChance: 0.45,
  },
];

/**
 * Country-wise / language-authentic opponent names with flags & avatars.
 */
export const COUNTRY_BOT_POOL: readonly CountryBotIdentity[] = [
  // India (Hindi / Marathi / Tamil / English)
  { name: 'Aarav', country: 'IN', flag: '🇮🇳', language: 'hi', avatar: '🐯' },
  { name: 'Vivaan', country: 'IN', flag: '🇮🇳', language: 'hi', avatar: '🦁' },
  { name: 'Rohan', country: 'IN', flag: '🇮🇳', language: 'mr', avatar: '🦊' },
  { name: 'Ananya', country: 'IN', flag: '🇮🇳', language: 'hi', avatar: '🦋' },
  { name: 'Karthik', country: 'IN', flag: '🇮🇳', language: 'ta', avatar: '🐲' },
  { name: 'Priya', country: 'IN', flag: '🇮🇳', language: 'hi', avatar: '🦄' },
  { name: 'Siddharth', country: 'IN', flag: '🇮🇳', language: 'mr', avatar: '🦉' },
  { name: 'Ishaan', country: 'IN', flag: '🇮🇳', language: 'hi', avatar: '🐧' },
  // USA / UK / Canada
  { name: 'Liam', country: 'US', flag: '🇺🇸', language: 'en', avatar: '🦊' },
  { name: 'Maya', country: 'US', flag: '🇺🇸', language: 'en', avatar: '🦄' },
  { name: 'Noah', country: 'US', flag: '🇺🇸', language: 'en', avatar: '🐼' },
  { name: 'Oliver', country: 'GB', flag: '🇬🇧', language: 'en', avatar: '🦉' },
  { name: 'Amelia', country: 'GB', flag: '🇬🇧', language: 'en', avatar: '🦋' },
  { name: 'Ethan', country: 'CA', flag: '🇨🇦', language: 'en', avatar: '🐨' },
  // Spain / Mexico / Brazil
  { name: 'Mateo', country: 'ES', flag: '🇪🇸', language: 'es', avatar: '🦁' },
  { name: 'Sofía', country: 'ES', flag: '🇪🇸', language: 'es', avatar: '🦋' },
  { name: 'Diego', country: 'MX', flag: '🇲🇽', language: 'es', avatar: '🐯' },
  { name: 'Lucas', country: 'BR', flag: '🇧🇷', language: 'pt', avatar: '🐸' },
  { name: 'Camila', country: 'BR', flag: '🇧🇷', language: 'pt', avatar: '🐙' },
  // France / Germany / Italy
  { name: 'Chloé', country: 'FR', flag: '🇫🇷', language: 'fr', avatar: '🦄' },
  { name: 'Hugo', country: 'FR', flag: '🇫🇷', language: 'fr', avatar: '🦊' },
  { name: 'Lukas', country: 'DE', flag: '🇩🇪', language: 'de', avatar: '🦉' },
  { name: 'Hannah', country: 'DE', flag: '🇩🇪', language: 'de', avatar: '🐼' },
  { name: 'Marco', country: 'IT', flag: '🇮🇹', language: 'it', avatar: '🦁' },
  { name: 'Giulia', country: 'IT', flag: '🇮🇹', language: 'it', avatar: '🦋' },
  // Japan / South Korea / Indonesia
  { name: 'Haruto', country: 'JP', flag: '🇯🇵', language: 'ja', avatar: '🐲' },
  { name: 'Yuki', country: 'JP', flag: '🇯🇵', language: 'ja', avatar: '🐧' },
  { name: 'Minjun', country: 'KR', flag: '🇰🇷', language: 'ko', avatar: '🐯' },
  { name: 'Jiwon', country: 'KR', flag: '🇰🇷', language: 'ko', avatar: '🐨' },
  { name: 'Bima', country: 'ID', flag: '🇮🇩', language: 'id', avatar: '🐸' },
  { name: 'Putri', country: 'ID', flag: '🇮🇩', language: 'id', avatar: '🦋' },
  // Turkey / Russia / Egypt / Philippines
  { name: 'Emre', country: 'TR', flag: '🇹🇷', language: 'tr', avatar: '🦊' },
  { name: 'Zeynep', country: 'TR', flag: '🇹🇷', language: 'tr', avatar: '🦄' },
  { name: 'Dmitry', country: 'RU', flag: '🇷🇺', language: 'ru', avatar: '🐼' },
  { name: 'Omar', country: 'EG', flag: '🇪🇬', language: 'ar', avatar: '🦁' },
  { name: 'Layla', country: 'EG', flag: '🇪🇬', language: 'ar', avatar: '🦉' },
  { name: 'Paolo', country: 'PH', flag: '🇵🇭', language: 'tl', avatar: '🐙' },
];

const GREETINGS = ['GLHF! 🍀', 'Hey! 👋', 'Good luck!', 'Let’s play! ⚡'] as const;
const GOOD_OWN_MOVE_EMOJIS = ['🔥', '😎', '🧱', '😏', 'Nice!'] as const;
const CLAP_OPPONENT_EMOJIS = ['👏', 'Nice wall! 👏', 'Well played! 👏', 'Whoa! 👏', 'Smart move!'] as const;
const CLOSE_GAME_EMOJIS = ['😅', 'Ooh close!', 'Tense! 👀'] as const;
const END_WIN_MESSAGES = ['GG! 🤝', 'Good game!', 'Well played! 👏'] as const;
const END_LOSE_MESSAGES = ['GG! Nice win 👏', 'Well played!', 'Rematch? 😅'] as const;

export function getBotTier(rating: number): BotTierConfig {
  const safe = Number.isFinite(rating) ? rating : 600;
  return (
    BOT_TIERS.find((t) => safe >= t.minRating && safe <= t.maxRating) ??
    BOT_TIERS[BOT_TIERS.length - 1]
  );
}

export function pickCountryBotIdentity(excludeName?: string): CountryBotIdentity {
  const lower = excludeName?.trim().toLowerCase();
  const pool = lower
    ? COUNTRY_BOT_POOL.filter((b) => b.name.toLowerCase() !== lower)
    : COUNTRY_BOT_POOL;
  return pool[Math.floor(Math.random() * pool.length)];
}

export function formatBotDisplayName(identity: Pick<CountryBotIdentity, 'flag' | 'name'>): string {
  return `${identity.flag} ${identity.name}`;
}

export function pickBotOpeningGreeting(rating: number): BotReaction | null {
  const tier = getBotTier(rating);
  if (Math.random() > Math.min(0.45, tier.emojiChance + 0.1)) return null;
  return {
    text: GREETINGS[Math.floor(Math.random() * GREETINGS.length)],
    delayMs: 1100 + Math.floor(Math.random() * 1400),
  };
}

/**
 * Decides the bot's next move + human-like thinking delay.
 * Lower tiers occasionally pause or make imperfect choices; higher tiers play sharply.
 */
export function planBotTurn(
  state: GameState,
  botRating: number,
  botSeat: PlayerId,
): { action: GameAction; thinkDelayMs: number; reaction: BotReaction | null } {
  const tier = getBotTier(botRating);
  const diff: AIDifficulty =
    Math.random() < tier.mistakeChance ? 'easy' : tier.difficulty;

  const oppSeat = (botSeat === 0 ? 1 : 0) as PlayerId;
  const oppDistBefore = shortestPathLength(state, oppSeat);
  const action = chooseAIMove(state, diff);

  // Human-like variable delay: quick instinctive steps, slower pauses for walls or tight positions
  let thinkDelayMs = tier.thinkBaseMs + Math.floor(Math.random() * tier.thinkSpreadMs);
  if (action.type === 'wall') {
    thinkDelayMs += Math.floor(Math.random() * tier.wallPauseBonusMs);
  }
  // Occasional deep-think pause (~14% of moves) so it feels genuinely human
  if (Math.random() < 0.14) {
    thinkDelayMs += 1400 + Math.floor(Math.random() * 1900);
  }

  // Evaluate whether the bot just played a really good wall to optionally send an emoji
  let reaction: BotReaction | null = null;
  if (action.type === 'wall' && Math.random() < tier.emojiChance) {
    if (oppDistBefore <= 4) {
      reaction = {
        text: GOOD_OWN_MOVE_EMOJIS[Math.floor(Math.random() * GOOD_OWN_MOVE_EMOJIS.length)],
        delayMs: 320 + Math.floor(Math.random() * 480),
      };
    } else if (Math.random() < 0.35) {
      reaction = {
        text: CLOSE_GAME_EMOJIS[Math.floor(Math.random() * CLOSE_GAME_EMOJIS.length)],
        delayMs: 420 + Math.floor(Math.random() * 520),
      };
    }
  }

  return { action, thinkDelayMs, reaction };
}

/**
 * Reacts with clapping/praise when the human player plays a smart wall or gets close to winning.
 */
export function reactToOpponentMove(
  prevState: GameState,
  nextState: GameState,
  botSeat: PlayerId,
  botRating: number,
): BotReaction | null {
  if (nextState.winner !== null) return null;
  const tier = getBotTier(botRating);
  const last = nextState.lastAction;
  if (!last || last.player === botSeat) return null;

  const botDistBefore = shortestPathLength(prevState, botSeat);
  const botDistAfter = shortestPathLength(nextState, botSeat);
  const detourAdded = botDistAfter - botDistBefore;

  if (last.type === 'wall' && detourAdded >= 2 && Math.random() < tier.emojiChance + 0.25) {
    return {
      text: CLAP_OPPONENT_EMOJIS[Math.floor(Math.random() * CLAP_OPPONENT_EMOJIS.length)],
      delayMs: 650 + Math.floor(Math.random() * 900),
    };
  }
  return null;
}

/**
 * Post-game message & whether the bot asks for a rematch (feels like a real player!).
 */
export function planBotPostGame(
  botWon: boolean,
  botRating: number,
): { message: BotReaction; wantsRematch: boolean; rematchDelayMs: number } {
  const tier = getBotTier(botRating);
  const pool = botWon ? END_WIN_MESSAGES : END_LOSE_MESSAGES;
  return {
    message: {
      text: pool[Math.floor(Math.random() * pool.length)],
      delayMs: 500 + Math.floor(Math.random() * 700),
    },
    wantsRematch: Math.random() < tier.rematchChance,
    rematchDelayMs: 1800 + Math.floor(Math.random() * 1900),
  };
}

// ---------------- Bot Leaderboard Integration ----------------

const BOT_LB_KEY = 'blockthem_bot_lb_v1';

interface StoredBotStats {
  playerId: string;
  name: string;
  avatar: string;
  rating: number;
  wins: number;
  losses: number;
}

function loadStoredBotStats(): Record<string, StoredBotStats> {
  try {
    const raw = localStorage.getItem(BOT_LB_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredBotStats>) : {};
  } catch {
    return {};
  }
}

function saveStoredBotStats(map: Record<string, StoredBotStats>): void {
  try {
    localStorage.setItem(BOT_LB_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function seedRatingForBotIndex(i: number): number {
  // Deterministic spread across Chess.com tiers (Beginner -> Grandmaster)
  const anchors = [
    1890, 1740, 1620, 1490, 1380, 1260, 1180, 1090, 995, 920,
    855, 790, 735, 680, 640, 610, 585, 550, 515, 480,
    440, 390, 340, 290,
  ];
  return anchors[i % anchors.length];
}

export function recordBotMatchForLeaderboard(
  nameWithFlag: string,
  avatar: string,
  botNewRating: number,
  botWon: boolean,
): void {
  const key = nameWithFlag.trim().toLowerCase();
  const map = loadStoredBotStats();
  const existing = map[key];
  map[key] = {
    playerId: `bot_${key.replace(/[^a-z0-9]/g, '_')}`,
    name: nameWithFlag,
    avatar,
    rating: Math.max(100, Math.round(botNewRating)),
    wins: (existing?.wins ?? 4) + (botWon ? 1 : 0),
    losses: (existing?.losses ?? 3) + (botWon ? 0 : 1),
  };
  saveStoredBotStats(map);
}

/**
 * Merges real server leaderboard entries with active country-wise bot entries
 * and the current player, sorted cleanly by rating descending.
 */
export function mergeLeaderboardWithBots(
  realEntries: LeaderboardEntry[],
  selfProfile: { playerId: string; name: string; avatar: string; rating: number },
): LeaderboardEntry[] {
  const byId = new Map<string, LeaderboardEntry>();

  // Real users first (always take priority)
  for (const e of realEntries) {
    byId.set(e.playerId, { ...e, rating: e.rating ?? 600 });
  }

  // Ensure current player always appears with their live rating
  if (!byId.has(selfProfile.playerId)) {
    byId.set(selfProfile.playerId, {
      rank: 0,
      playerId: selfProfile.playerId,
      name: selfProfile.name,
      avatar: selfProfile.avatar,
      rating: selfProfile.rating,
      wins: 0,
      losses: 0,
      games: 0,
    });
  }

  // Add bots the player actually played (with updated ratings/W-L)
  const stored = loadStoredBotStats();
  for (const b of Object.values(stored)) {
    if (!byId.has(b.playerId)) {
      byId.set(b.playerId, {
        rank: 0,
        playerId: b.playerId,
        name: b.name,
        avatar: b.avatar,
        rating: b.rating,
        wins: b.wins,
        losses: b.losses,
        games: b.wins + b.losses,
      });
    }
  }

  // Fill out the rest of the country-wise pool so the leaderboard feels active
  for (let i = 0; i < Math.min(20, COUNTRY_BOT_POOL.length); i++) {
    const bot = COUNTRY_BOT_POOL[i];
    const displayName = formatBotDisplayName(bot);
    const id = `bot_${displayName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    if (!byId.has(id)) {
      const rating = seedRatingForBotIndex(i);
      const wins = 8 + ((i * 5) % 19);
      const losses = 4 + ((i * 3) % 12);
      byId.set(id, {
        rank: 0,
        playerId: id,
        name: displayName,
        avatar: bot.avatar,
        rating,
        wins,
        losses,
        games: wins + losses,
      });
    }
  }

  return [...byId.values()]
    .sort((a, b) => (b.rating ?? 600) - (a.rating ?? 600))
    .slice(0, 30)
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));
}

