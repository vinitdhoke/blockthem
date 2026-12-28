import './styles.css';
import { renderGameScreen } from './components/GameScreen';
import { renderHomeScreen } from './components/HomeScreen';
import { renderLobbyScreen } from './components/LobbyScreen';
import { renderModal } from './components/Modals';
import { renderReplayScreen } from './components/ReplayScreen';
import { renderAvatarBadge } from './components/Avatar';
import { isBoardFlipped } from './components/Board';
import { WallDragController } from './components/WallDrag';
import {
  ADSTERRA_CONFIG,
  markGameplayStarted,
  mountAdsterraInterstitial,
  shouldShowEndGameAd,
} from './game/ads';
import { chooseAIMove } from './game/ai';
import {
  fetchLeaderboardFromServer,
  fetchUserFromServer,
  reportMatchResultOnServer,
  sendPresenceHeartbeat,
  updateUserOnServer,
  type ServerUser,
} from './game/api';
import { MAX_CHAT_LEN, TURN_CLOCK_MS } from './game/constants';
import {
  applyAction,
  createInitialState,
  eliminatePlayer,
  validateWall,
} from './game/engine';
import { OnlineClient } from './game/network';
import { P2PRoomClient } from './game/p2pRoom';
import {
  mergeLeaderboardWithBots,
  pickBotOpeningGreeting,
  pickCountryBotIdentity,
  planBotPostGame,
  planBotTurn,
  reactToOpponentMove,
  recordBotMatchForLeaderboard,
} from './game/botEngine';
import { incrementGamesFinished, resolvePostGamePopup } from './game/prompts';
import { computeEloUpdate, pickMatchedDifficulty, pickMatchedRating } from './game/rating';
import {
  isMuted,
  playButtonPop,
  playErrorSound,
  playLoseSound,
  playMoveSound,
  playWallSound,
  playWinSound,
  setMuted,
} from './game/sound';
import { savePawnPiece, saveProfile, saveWallSkin } from './game/storage';
import {
  buildReplayShareUrl,
  decodeReplayParam,
  deleteReplayLocal,
  exportReplayJson,
  loadSavedReplays,
  saveReplayLocal,
  type RecordedStep,
  type SavedReplay,
} from './game/replays';
import { createAppState, formatClock } from './game/store';
import type {
  AIDifficulty,
  GameAction,
  GameState,
  RoomSnapshot,
  ServerMessage,
} from './game/types';

const state = createAppState();
const root = document.querySelector<HTMLDivElement>('#app')!;

let toastTimer: number | null = null;
let aiTimer: number | null = null;
let matchTimeoutTimer: number | null = null;
let replyTimer: number | null = null;
let lastRenderedModal = state.modal;
let pendingPostGamePopup: 'install' | 'invite' | null = null;
let adCountdownTimer: number | null = null;
let pendingAfterAd: (() => void) | null = null;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e as BeforeInstallPromptEvent;
  state.canNativeInstall = true;
  if (state.screen === 'home') render();
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  state.canNativeInstall = false;
  state.isInstalled = true;
  showToast('Installed on home screen!');
  if (state.screen === 'home') render();
});

const MATCH_SEARCH_TIMEOUT_MS = 3000;
const FRIENDLY_REPLIES = [
  'Good luck! 🍀',
  'Nice move! 👍',
  'Nice wall! 🔥',
  'Well played! 👏',
  'Haha close one!',
  'Ooh smart!',
];

let usingP2P = false;

const online = new OnlineClient(handleServerMessage, (status) => {
  state.connStatus = status;
});
online.setProfile(state.profile);

const p2p = new P2PRoomClient((msg) => handleServerMessage(msg));
p2p.setProfile(state.profile);

let activeMoveLog: RecordedStep[] = [];
let lastLoggedMoveCount = 0;

function resetMoveLog(): void {
  activeMoveLog = [];
  lastLoggedMoveCount = 0;
  state.isRecording = false;
}

function buildReplayTitle(): string {
  const mySeat = state.mode === 'online' ? (state.mySeat ?? 0) : 0;
  const opp =
    state.matchedOpponent?.name ||
    (state.room?.seats.find((s) => s.seat !== mySeat)?.name ?? null) ||
    (state.botCount > 1 ? `${state.botCount} Bots` : 'Bot');
  if (state.game.winner !== null) {
    return `vs ${opp} (${state.game.winner === mySeat ? 'Won' : 'Lost'})`;
  }
  return `vs ${opp}`;
}

function saveCurrentReplay(silent = false): SavedReplay | null {
  if (activeMoveLog.length === 0) {
    if (!silent) showToast('No moves yet to save');
    return null;
  }
  const replay: SavedReplay = {
    id: `rep_${Date.now()}`,
    title: buildReplayTitle(),
    createdAt: Date.now(),
    playerCount: state.game.pawns.length,
    mySeat: state.mode === 'online' ? (state.mySeat ?? 0) : 0,
    winner: state.game.winner,
    steps: activeMoveLog.map((s) => ({ player: s.player, action: { ...s.action } })),
  };
  state.savedReplays = saveReplayLocal(replay);
  state.isRecording = false;
  if (!silent) showToast(`Saved ${replay.steps.length} moves locally!`);
  return replay;
}

function openReplayViewer(replay: SavedReplay): void {
  state.activeReplay = replay;
  state.replayIndex = 0;
  state.modal = 'none';
  state.screen = 'replay';
  render();
}

const wallDrag = new WallDragController(
  root,
  () => ({ game: state.game, canDrag: isMyTurn(), flipped: isBoardFlipped(state) }),
  (action) => executeAction(action),
);

// ---------- Helpers ----------

function isMyTurn(): boolean {
  if (state.game.winner !== null || state.aiThinking) return false;
  if (state.mode === 'bots') return state.game.turn === 0;
  if (state.mode === 'online') {
    if (state.matchedOpponent) {
      return state.mySeat !== null && state.game.turn === state.mySeat;
    }
    return state.mySeat !== null && state.game.turn === state.mySeat;
  }
  return false;
}

function clearMatchTimer(): void {
  if (matchTimeoutTimer !== null) {
    window.clearTimeout(matchTimeoutTimer);
    matchTimeoutTimer = null;
  }
}

function clearReplyTimer(): void {
  if (replyTimer !== null) {
    window.clearTimeout(replyTimer);
    replyTimer = null;
  }
}

function recordRatingIfOnlineFinished(): void {
  if (state.mode !== 'online' || state.game.winner === null || state.ratingRecordedForGame) return;
  const mySeat = state.mySeat ?? 0;
  const won = state.game.winner === mySeat;
  state.ratingRecordedForGame = true;

  let oppRating: number | null = null;
  if (state.matchedOpponent) {
    oppRating = state.matchedOpponent.rating;
  } else if (state.room && state.room.seats.length === 2) {
    const opp = state.room.seats.find((s) => s.seat !== mySeat);
    oppRating = opp?.rating ?? state.profile.rating;
  }

  if (oppRating === null) return;
  const { newRating, delta } = computeEloUpdate(state.profile.rating, oppRating, won);
  state.profile.rating = newRating;
  state.lastRatingDelta = delta;
  saveProfile(state.profile);
  online.setProfile(state.profile);

  if (state.matchedOpponent) {
    const opp = state.matchedOpponent;
    const oppDisplay = `${opp.flag ? `${opp.flag} ` : ''}${opp.name}`;
    const botElo = computeEloUpdate(opp.rating, state.profile.rating - delta, !won);
    recordBotMatchForLeaderboard(oppDisplay, opp.avatar, botElo.newRating, !won);
    void reportMatchResultOnServer(state.profile.playerId, oppRating, won, true).then((res) => {
      if (res?.user) {
        applyServerUser(res.user);
        state.lastRatingDelta = res.delta;
      }
      state.leaderboard = mergeLeaderboardWithBots(res?.leaderboard ?? [], state.profile);
      render();
    });
  } else {
    void hydrateUserFromServer();
    void fetchLiveLeaderboard();
  }
}

let reactionTimer: number | null = null;
let rematchInviteTimer: number | null = null;

function showOpponentReaction(text: string): void {
  state.opponentReaction = text;
  if (reactionTimer !== null) window.clearTimeout(reactionTimer);
  const existing = root.querySelector<HTMLElement>('#opp-reaction');
  if (existing) {
    existing.textContent = text;
  } else if (state.screen === 'game') {
    render();
  }
  reactionTimer = window.setTimeout(() => {
    state.opponentReaction = null;
    root.querySelector('#opp-reaction')?.remove();
  }, 2900);
}

function clearBotTimers(): void {
  if (reactionTimer !== null) {
    window.clearTimeout(reactionTimer);
    reactionTimer = null;
  }
  if (rematchInviteTimer !== null) {
    window.clearTimeout(rematchInviteTimer);
    rematchInviteTimer = null;
  }
  state.opponentReaction = null;
  state.opponentWantsRematch = false;
}

function launchSeamlessMatchedGame(): void {
  clearMatchTimer();
  clearAiTimer();
  clearReplyTimer();
  clearBotTimers();
  clearChat();

  const identity = pickCountryBotIdentity(state.profile.name);
  const oppRating = pickMatchedRating(state.profile.rating);
  const difficulty = pickMatchedDifficulty(state.profile.rating);
  const mySeat = Math.random() < 0.5 ? 0 : 1;
  const oppSeat = mySeat === 0 ? 1 : 0;

  state.mode = 'online';
  state.queued = false;
  state.room = null;
  state.mySeat = mySeat;
  state.matchedOpponent = {
    name: identity.name,
    flag: identity.flag,
    country: identity.country,
    avatar: identity.avatar,
    rating: oppRating,
    difficulty,
    seat: oppSeat,
  };
  state.lastRatingDelta = null;
  state.ratingRecordedForGame = false;
  state.game = createInitialState(2);
  state.timers = [TURN_CLOCK_MS, TURN_CLOCK_MS];
  state.lastClockTick = Date.now();
  state.screen = 'game';
  state.modal = 'none';
  markGameplayStarted();
  render();

  const greeting = pickBotOpeningGreeting(oppRating);
  if (greeting) {
    window.setTimeout(() => {
      if (state.screen === 'game' && state.matchedOpponent) {
        showOpponentReaction(greeting.text);
      }
    }, greeting.delayMs);
  }

  if (state.game.turn === oppSeat) {
    scheduleAIMove();
  }
}

function showToast(text: string): void {
  state.toastText = text;
  state.toastVisible = true;
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  renderToast();
  toastTimer = window.setTimeout(() => {
    state.toastVisible = false;
    renderToast();
  }, 2400);
}

function renderToast(): void {
  let el = document.querySelector<HTMLDivElement>('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = state.toastText;
  el.classList.toggle('visible', state.toastVisible);
}

function applyServerUser(user: ServerUser): void {
  state.profile.playerId = user.playerId;
  state.profile.name = user.name;
  state.profile.avatar = user.avatar;
  state.profile.rating = user.rating;
  state.showHint = user.settings.showHint;
  state.difficulty = user.settings.difficulty;
  setMuted(user.settings.muted);
  saveProfile(state.profile);
  online.setProfile(state.profile);
}

async function hydrateUserFromServer(): Promise<void> {
  const user = await fetchUserFromServer(state.profile.playerId);
  if (user) {
    applyServerUser(user);
    render();
  }
}

function persistSettings(): void {
  void updateUserOnServer({
    playerId: state.profile.playerId,
    muted: isMuted(),
    showHint: state.showHint,
    difficulty: state.difficulty,
  });
}

function clearAiTimer(): void {
  if (aiTimer !== null) {
    window.clearTimeout(aiTimer);
    aiTimer = null;
  }
  state.aiThinking = false;
}

function clearChat(): void {
  state.chatMessages = [];
  state.chatDraft = '';
  state.unreadChat = false;
  if (state.modal === 'chat') state.modal = 'none';
}

function playFeedback(prev: GameState | null, next: GameState): void {
  if (next.moveCount === 0) {
    activeMoveLog = [];
    lastLoggedMoveCount = 0;
  } else if (next.lastAction && next.moveCount > lastLoggedMoveCount) {
    lastLoggedMoveCount = next.moveCount;
    const { player, ...action } = next.lastAction;
    activeMoveLog.push({ player, action });
  }
  if (next.winner !== null && (!prev || prev.winner === null)) {
    if (state.isRecording && activeMoveLog.length > 0) {
      saveCurrentReplay(true);
      showToast(`Game saved (${activeMoveLog.length} moves)!`);
    }
    const gamesCount = incrementGamesFinished();
    pendingPostGamePopup = resolvePostGamePopup(state.isInstalled, gamesCount);
    const mySeat = state.mode === 'online' ? state.mySeat : 0;
    if (mySeat !== null && next.winner === mySeat) playWinSound();
    else playLoseSound();
    // Human-like post-game reaction + occasional rematch request from bot engine
    if (state.matchedOpponent) {
      const botWon = next.winner === state.matchedOpponent.seat;
      const post = planBotPostGame(botWon, state.matchedOpponent.rating);
      window.setTimeout(() => {
        if (state.screen === 'game' && state.matchedOpponent) {
          showOpponentReaction(post.message.text);
        }
      }, post.message.delayMs);
      if (post.wantsRematch) {
        if (rematchInviteTimer !== null) window.clearTimeout(rematchInviteTimer);
        rematchInviteTimer = window.setTimeout(() => {
          if (state.screen === 'game' && state.game.winner !== null && state.matchedOpponent) {
            state.opponentWantsRematch = true;
            render();
          }
        }, post.rematchDelayMs);
      }
    }
    return;
  }
  // If human just played a smart wall, bot occasionally claps like a real player!
  if (prev && state.matchedOpponent) {
    const clap = reactToOpponentMove(prev, next, state.matchedOpponent.seat as 0 | 1, state.matchedOpponent.rating);
    if (clap) {
      window.setTimeout(() => {
        if (state.screen === 'game' && state.game.winner === null && state.matchedOpponent) {
          showOpponentReaction(clap.text);
        }
      }, clap.delayMs);
    }
  }
  if (next.lastAction?.type === 'wall') playWallSound();
  else if (next.lastAction?.type === 'move') playMoveSound();
}

function clearAdCountdown(): void {
  if (adCountdownTimer !== null) {
    window.clearInterval(adCountdownTimer);
    adCountdownTimer = null;
  }
}

function showAdThen(nextStep: () => void): void {
  if (!shouldShowEndGameAd()) {
    nextStep();
    return;
  }
  clearAdCountdown();
  pendingAfterAd = nextStep;
  state.modal = 'ad';
  render();

  const mount = root.querySelector<HTMLElement>('#adsterra-interstitial-mount');
  mountAdsterraInterstitial(mount);

  let remaining = ADSTERRA_CONFIG.countdownSeconds;
  const btn = root.querySelector<HTMLButtonElement>('#ad-continue-btn');
  if (remaining <= 0) {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Close ✕';
    }
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.textContent = `Close in ${remaining}s`;
  }

  adCountdownTimer = window.setInterval(() => {
    remaining -= 1;
    const activeBtn = root.querySelector<HTMLButtonElement>('#ad-continue-btn');
    if (remaining <= 0) {
      clearAdCountdown();
      if (activeBtn) {
        activeBtn.disabled = false;
        activeBtn.textContent = 'Close ✕';
      }
      return;
    }
    if (activeBtn) {
      activeBtn.textContent = `Close in ${remaining}s`;
    }
  }, 1000);
}

function flushPendingPostGamePopup(): void {
  if (!pendingPostGamePopup) return;
  state.modal = pendingPostGamePopup;
  pendingPostGamePopup = null;
  render();
}

async function triggerInstallAction(): Promise<void> {
  if (deferredInstallPrompt) {
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        state.isInstalled = true;
        showToast('Adding to home screen!');
      }
    } catch {
      // ignore prompt failure
    }
    deferredInstallPrompt = null;
    state.canNativeInstall = false;
    state.modal = 'none';
    render();
    return;
  }
  state.modal = 'install';
  render();
}

function reasonText(reason?: string): string {
  switch (reason) {
    case 'no_walls': return 'No walls left';
    case 'overlap':
    case 'crossing': return 'Blocked';
    case 'blocks_path': return 'Cannot trap';
    default: return 'Invalid';
  }
}

function copyCode(code: string | null): void {
  if (!code) return;
  navigator.clipboard?.writeText(code).then(
    () => showToast(`Copied: ${code}`),
    () => showToast(code),
  );
}

async function shareLink(title: string, text: string, url: string): Promise<void> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch {
      // User cancelled or share failed; fall back to copy
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    showToast('Link copied!');
  } catch {
    showToast(url);
  }
}

function getRoomInviteUrl(code: string): string {
  return `${window.location.origin}/?room=${encodeURIComponent(code)}`;
}

async function checkRoomDeepLink(): Promise<void> {
  try {
    const params = new URLSearchParams(window.location.search);
    const code = (params.get('room') || '').trim().toUpperCase();
    if (!code) return;
    // Remove ?room= from address bar cleanly so refresh doesn't re-trigger join
    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    try {
      usingP2P = false;
      await online.connect();
      online.joinRoom(code);
    } catch {
      usingP2P = true;
      p2p.setProfile(state.profile);
      await p2p.joinRoom(code);
    }
  } catch {
    usingP2P = false;
    playErrorSound();
    showToast('Could not join room');
  }
}

// ---------- Live Clock & Reconnect Countdown ----------

window.setInterval(() => {
  if (state.screen !== 'game') return;
  const now = Date.now();
  const elapsed = now - state.lastClockTick;
  state.lastClockTick = now;

  if (state.game.winner === null) {
    const turn = state.game.turn;
    const prev = state.timers[turn] ?? TURN_CLOCK_MS;
    const next = Math.max(0, prev - elapsed);
    state.timers[turn] = next;

    const timerEl = root.querySelector<HTMLElement>(`[data-timer-seat="${turn}"]`);
    if (timerEl) {
      timerEl.textContent = formatClock(next);
      timerEl.classList.toggle('low', next <= 20_000);
    }

    if ((state.mode === 'bots' || state.matchedOpponent) && next === 0) {
      clearAiTimer();
      state.game = eliminatePlayer(state.game, turn, 'timeout');
      if (state.game.winner !== null) {
        clearChat();
        recordRatingIfOnlineFinished();
        playFeedback(null, state.game);
      }
      render();
      if (state.game.winner === null && isOpponentAITurn()) {
        scheduleAIMove();
      }
    }
  }

  if (state.mode === 'online' && state.room) {
    const dcSeat = state.room.seats.find((s) => !s.connected && s.reconnectDeadline !== null);
    const banner = root.querySelector<HTMLElement>('#reconnect-banner');
    if (dcSeat?.reconnectDeadline && banner) {
      const secs = Math.max(0, Math.ceil((dcSeat.reconnectDeadline - now) / 1000));
      banner.textContent = `${dcSeat.name} left — ${secs}s to rejoin`;
    }
  }
}, 250);

// ---------- Online Sync ----------

function isOpponentAITurn(): boolean {
  if (state.game.winner !== null) return false;
  if (state.mode === 'bots') return state.game.turn !== 0;
  if (state.mode === 'online' && state.matchedOpponent) {
    return state.game.turn === state.matchedOpponent.seat;
  }
  return false;
}

function applyRoomSnapshot(room: RoomSnapshot, yourSeat?: number): void {
  const prevGame = state.room?.state ?? null;
  state.room = room;
  if (typeof yourSeat === 'number') state.mySeat = yourSeat;
  if (room.state) {
    state.game = room.state;
    state.timers = [...room.timers];
    state.lastClockTick = Date.now();
    if (room.state.winner !== null) {
      clearChat();
      recordRatingIfOnlineFinished();
    }
    playFeedback(prevGame, room.state);
  }
}

function handleServerMessage(msg: ServerMessage): void {
  switch (msg.type) {
    case 'welcome':
      break;
    case 'profile_synced':
      if (state.modal === 'profile') break; // don't clobber active edits
      applyServerUser(msg.user);
      if (state.screen === 'home') render();
      break;
    case 'leaderboard':
      state.leaderboard = mergeLeaderboardWithBots(msg.entries, state.profile);
      state.leaderboardLoading = false;
      if (state.modal === 'leaderboard') render();
      break;
    case 'room_update':
      clearMatchTimer();
      state.matchedOpponent = null;
      state.mode = 'online';
      state.queued = false;
      applyRoomSnapshot(msg.room, msg.yourSeat);
      state.screen = msg.room.status === 'waiting' ? 'lobby' : 'game';
      state.modal = 'none';
      render();
      break;
    case 'game_started':
      clearMatchTimer();
      state.matchedOpponent = null;
      state.lastRatingDelta = null;
      state.ratingRecordedForGame = false;
      state.mode = 'online';
      state.queued = false;
      state.rematchRequested = false;
      clearChat();
      applyRoomSnapshot(msg.room, msg.yourSeat);
      state.screen = 'game';
      state.modal = 'none';
      markGameplayStarted();
      render();
      break;
    case 'state_update':
      applyRoomSnapshot(msg.room);
      render();
      break;
    case 'queued':
      state.queued = true;
      state.room = null;
      state.screen = 'lobby';
      state.modal = 'none';
      render();
      break;
    case 'queue_cancelled':
      if (state.screen === 'lobby' && state.queued && !state.matchedOpponent) {
        state.queued = false;
        state.screen = 'home';
        render();
      }
      break;
    case 'player_disconnected':
      applyRoomSnapshot(msg.room);
      showToast(`${msg.name} disconnected (20s)`);
      render();
      break;
    case 'player_reconnected':
      applyRoomSnapshot(msg.room);
      showToast(`${msg.name} rejoined`);
      render();
      break;
    case 'rematch_requested':
      showToast(`${msg.name} wants a rematch`);
      break;
    case 'chat_message':
      if (state.game.winner !== null) return;
      state.chatMessages.push({
        id: msg.id,
        seat: msg.seat,
        name: msg.name,
        avatar: msg.avatar,
        text: msg.text,
        ts: msg.ts,
      });
      if (state.modal !== 'chat') state.unreadChat = true;
      render();
      break;
    case 'chat_cleared':
      clearChat();
      render();
      break;
    case 'error':
      playErrorSound();
      showToast(msg.message);
      break;
  }
}

async function fetchLiveLeaderboard(): Promise<void> {
  state.leaderboardLoading = true;
  render();
  try {
    const entries = await fetchLeaderboardFromServer();
    state.leaderboard = mergeLeaderboardWithBots(entries, state.profile);
    state.leaderboardLoading = false;
    render();
    return;
  } catch {
    // fallback to WebSocket
  }
  try {
    await online.connect();
    online.getLeaderboard();
  } catch {
    state.leaderboardLoading = false;
    state.leaderboard = mergeLeaderboardWithBots([], state.profile);
    render();
  }
}

// ---------- Game Actions ----------

function startBotGame(): void {
  clearMatchTimer();
  clearAiTimer();
  clearReplyTimer();
  clearChat();
  const totalPlayers = state.botCount + 1;
  state.mode = 'bots';
  state.room = null;
  state.matchedOpponent = null;
  state.lastRatingDelta = null;
  state.ratingRecordedForGame = false;
  state.mySeat = 0;
  state.game = createInitialState(totalPlayers);
  state.timers = Array(totalPlayers).fill(TURN_CLOCK_MS);
  state.lastClockTick = Date.now();
  state.screen = 'game';
  state.modal = 'none';
  markGameplayStarted();
  render();
}

function leaveToHome(): void {
  if (state.isRecording && activeMoveLog.length > 0) {
    saveCurrentReplay(false);
  }
  resetMoveLog();
  clearBotTimers();
  clearMatchTimer();
  clearAiTimer();
  clearReplyTimer();
  wallDrag.cancel();
  clearChat();
  if (state.mode === 'online' && !state.matchedOpponent) {
    if (usingP2P) p2p.leaveRoom();
    else online.leaveRoom();
  }
  usingP2P = false;
  state.room = null;
  state.matchedOpponent = null;
  state.lastRatingDelta = null;
  state.ratingRecordedForGame = false;
  state.mySeat = null;
  state.queued = false;
  state.rematchRequested = false;
  state.screen = 'home';
  state.modal = 'none';
  render();
}

function executeAction(action: GameAction): void {
  if (!isMyTurn()) return;

  if (state.mode === 'online' && !state.matchedOpponent) {
    if (action.type === 'wall') {
      const check = validateWall(state.game, action.row, action.col, action.orientation, state.game.turn);
      if (!check.valid) {
        playErrorSound();
        showToast(reasonText(check.reason));
        return;
      }
    }
    if (usingP2P) p2p.sendAction(action);
    else online.sendAction(action);
    return;
  }

  const prev = state.game;
  const result = applyAction(state.game, action, state.game.turn);
  if (!result.ok) {
    playErrorSound();
    showToast(result.reason);
    return;
  }

  state.game = result.state;
  state.lastClockTick = Date.now();
  if (state.game.winner !== null) {
    clearChat();
    recordRatingIfOnlineFinished();
  }
  playFeedback(prev, result.state);
  render();

  if (isOpponentAITurn()) {
    scheduleAIMove();
  }
}

function handleResign(): void {
  if (state.game.winner !== null) return;
  if (state.mode === 'online' && !state.matchedOpponent) {
    if (usingP2P) p2p.resign();
    else online.resign();
    return;
  }
  clearAiTimer();
  clearReplyTimer();
  clearChat();
  const mySeat = (state.mySeat ?? 0) as 0 | 1 | 2 | 3;
  state.game = eliminatePlayer(state.game, mySeat, 'resign');
  if (state.game.winner === null) {
    state.game.winner = state.game.turn;
    state.game.winReason = 'resign';
  }
  recordRatingIfOnlineFinished();
  playLoseSound();
  render();
}

function sendChatText(raw: string): void {
  const text = raw.trim().slice(0, MAX_CHAT_LEN);
  if (!text || state.game.winner !== null) return;
  state.chatDraft = '';

  if (state.mode === 'online' && !state.matchedOpponent) {
    if (usingP2P) p2p.sendChat(text);
    else online.sendChat(text);
    return;
  }

  const mySeat = state.mySeat ?? 0;
  state.chatMessages.push({
    id: `${Date.now()}_${Math.random()}`,
    seat: mySeat,
    name: state.profile.name,
    avatar: state.profile.avatar,
    text,
    ts: Date.now(),
  });
  render();

  // Occasional natural reply in seamless online match
  if (state.matchedOpponent && Math.random() < 0.55) {
    clearReplyTimer();
    const opp = state.matchedOpponent;
    replyTimer = window.setTimeout(() => {
      if (state.game.winner !== null || !state.matchedOpponent) return;
      const reply = FRIENDLY_REPLIES[Math.floor(Math.random() * FRIENDLY_REPLIES.length)];
      state.chatMessages.push({
        id: `${Date.now()}_r`,
        seat: opp.seat,
        name: opp.name,
        avatar: opp.avatar,
        text: reply,
        ts: Date.now(),
      });
      if (state.modal !== 'chat') state.unreadChat = true;
      render();
    }, 1100 + Math.floor(Math.random() * 1400));
  }
}

function scheduleAIMove(): void {
  clearAiTimer();
  if (!isOpponentAITurn()) return;
  state.aiThinking = true;
  if (!state.matchedOpponent) render();

  const actor = state.game.turn;
  let plannedAction: GameAction;
  let delay: number;
  let reaction: { text: string; delayMs: number } | null = null;

  if (state.matchedOpponent) {
    const plan = planBotTurn(state.game, state.matchedOpponent.rating, actor);
    plannedAction = plan.action;
    delay = plan.thinkDelayMs;
    reaction = plan.reaction;
  } else {
    plannedAction = chooseAIMove(state.game, state.difficulty);
    delay = 320;
  }

  aiTimer = window.setTimeout(() => {
    const prev = state.game;
    const result = applyAction(state.game, plannedAction, actor);
    state.aiThinking = false;
    aiTimer = null;
    if (result.ok) {
      state.game = result.state;
      state.lastClockTick = Date.now();
      if (state.game.winner !== null) {
        clearChat();
        recordRatingIfOnlineFinished();
      }
      playFeedback(prev, result.state);
      if (reaction && state.game.winner === null && state.matchedOpponent) {
        window.setTimeout(() => {
          if (state.screen === 'game' && state.matchedOpponent) {
            showOpponentReaction(reaction!.text);
          }
        }, reaction.delayMs);
      }
    }
    render();
    if (isOpponentAITurn()) {
      scheduleAIMove();
    }
  }, delay);
}

// ---------- Render & Event Binding ----------

function render(): void {
  const modalJustOpened = state.modal !== 'none' && state.modal !== lastRenderedModal;
  lastRenderedModal = state.modal;

  const screenHtml =
    state.screen === 'home'
      ? renderHomeScreen(state)
      : state.screen === 'lobby'
        ? renderLobbyScreen(state)
        : state.screen === 'replay'
          ? renderReplayScreen(state)
          : renderGameScreen(state, isMyTurn());

  root.innerHTML = screenHtml + renderModal(state);
  if (modalJustOpened) {
    root.querySelector('.overlay')?.classList.add('modal-animate');
  }
  bindEvents();
  renderToast();

  const list = root.querySelector<HTMLDivElement>('#chat-list');
  if (list) list.scrollTop = list.scrollHeight;
}

function bindEvents(): void {
  // Subtle Candy-style bubble pop on every interactive button tap
  root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)').forEach((btn) => {
    btn.addEventListener('pointerdown', () => playButtonPop(), { passive: true });
  });

  // Home
  root.querySelector('#home-play-online')?.addEventListener('click', () => {
    clearMatchTimer();
    clearAiTimer();
    clearReplyTimer();
    state.matchedOpponent = null;
    state.room = null;
    state.queued = true;
    state.screen = 'lobby';
    state.modal = 'none';
    render();

    // Maximum 3 seconds to find a real online player, else seamlessly match a real-feeling opponent
    matchTimeoutTimer = window.setTimeout(() => {
      if (state.screen === 'lobby' && state.queued) {
        online.cancelQueue();
        launchSeamlessMatchedGame();
      }
    }, MATCH_SEARCH_TIMEOUT_MS);

    online
      .connect()
      .then(() => {
        if (state.screen === 'lobby' && state.queued) {
          online.quickMatch();
        }
      })
      .catch(() => {
        // Fallback will naturally launch after the 3s search window
      });
  });
  root.querySelector('#home-play-bots')?.addEventListener('click', () => {
    state.modal = 'bots';
    render();
  });
  root.querySelector('#home-personal-room')?.addEventListener('click', () => {
    state.modal = 'personal';
    render();
  });
  root.querySelector('#home-invite')?.addEventListener('click', () => {
    void shareLink(
      'BlockWall',
      'Challenge me to a quick match of BlockWall!',
      window.location.origin,
    );
  });
  root.querySelector('#home-install')?.addEventListener('click', () => {
    void triggerInstallAction();
  });
  root.querySelector('#home-replays')?.addEventListener('click', () => {
    state.savedReplays = loadSavedReplays();
    state.modal = 'replays';
    render();
  });
  root.querySelector('#home-leaderboard')?.addEventListener('click', () => {
    state.modal = 'leaderboard';
    fetchLiveLeaderboard();
  });
  root.querySelector('#home-profile')?.addEventListener('click', () => {
    state.modal = 'profile';
    render();
  });
  root.querySelector('#home-settings')?.addEventListener('click', () => {
    state.modal = 'settings';
    render();
  });

  // Lobby
  root.querySelector('#lobby-copy')?.addEventListener('click', () => copyCode(state.room?.code ?? null));
  root.querySelector('#lobby-share')?.addEventListener('click', () => {
    if (!state.room?.code) return;
    void shareLink(
      'Join my Blockthem room',
      `Join my Blockthem room (${state.room.code})!`,
      getRoomInviteUrl(state.room.code),
    );
  });
  root.querySelector('#lobby-cancel')?.addEventListener('click', () => {
    clearMatchTimer();
    if (state.queued) online.cancelQueue();
    leaveToHome();
  });
  root.querySelector('#lobby-start')?.addEventListener('click', () => {
    if (usingP2P) p2p.startRoom();
    else online.startRoom();
  });

  // Game Header
  root.querySelector('#btn-home')?.addEventListener('click', leaveToHome);
  root.querySelector('#btn-copy-code')?.addEventListener('click', () => copyCode(state.room?.code ?? null));
  root.querySelector('#btn-chat')?.addEventListener('click', () => {
    state.unreadChat = false;
    state.modal = 'chat';
    render();
  });
  root.querySelector('#btn-record')?.addEventListener('click', () => {
    if (state.isRecording) {
      saveCurrentReplay(false);
    } else {
      state.isRecording = true;
      showToast('Recording moves… tap again to save');
    }
    render();
  });
  root.querySelector('#btn-hint')?.addEventListener('click', () => {
    state.showHint = !state.showHint;
    persistSettings();
    render();
  });
  root.querySelector('#btn-sound')?.addEventListener('click', () => {
    setMuted(!isMuted());
    persistSettings();
    render();
  });

  // Wall Drag & Drop Handles
  root.querySelector('#drag-wall-h')?.addEventListener('pointerdown', (e) => wallDrag.start('h', e as PointerEvent));
  root.querySelector('#drag-wall-v')?.addEventListener('pointerdown', (e) => wallDrag.start('v', e as PointerEvent));

  // Dock & Board
  root.querySelector('#btn-resign')?.addEventListener('click', () => {
    if (state.game.winner !== null) return;
    state.modal = 'resign';
    render();
  });
  root.querySelectorAll<SVGRectElement>('.tile-move-target').forEach((el) => {
    el.addEventListener('click', () => {
      executeAction({
        type: 'move',
        row: Number(el.dataset.cellRow),
        col: Number(el.dataset.cellCol),
      });
    });
  });

  // Win Overlay
  root.querySelector('#btn-win-home')?.addEventListener('click', () => {
    showAdThen(() => {
      leaveToHome();
      flushPendingPostGamePopup();
    });
  });
  root.querySelector('#btn-rematch')?.addEventListener('click', () => {
    showAdThen(() => {
      if (state.mode === 'online' && !state.matchedOpponent) {
        // Room socket is destroyed after game end; start a fresh online match cleanly
        leaveToHome();
        root.querySelector<HTMLButtonElement>('#home-play-online')?.click();
      } else if (state.mode === 'online' && state.matchedOpponent) {
        launchSeamlessMatchedGame();
      } else {
        startBotGame();
      }
      flushPendingPostGamePopup();
    });
  });
  root.querySelector('#ad-continue-btn')?.addEventListener('click', () => {
    clearAdCountdown();
    state.modal = 'none';
    const next = pendingAfterAd;
    pendingAfterAd = null;
    if (next) next();
    else render();
  });

  // Modal Close
  root.querySelector('#modal-close')?.addEventListener('click', () => {
    state.modal = 'none';
    render();
  });
  root.querySelector('#modal-close-done')?.addEventListener('click', () => {
    state.modal = 'none';
    render();
  });
  root.querySelector('#resign-confirm-btn')?.addEventListener('click', () => {
    state.modal = 'none';
    handleResign();
  });
  root.querySelector('#install-popup-btn')?.addEventListener('click', () => {
    void triggerInstallAction();
  });
  root.querySelector('#invite-popup-btn')?.addEventListener('click', () => {
    void shareLink(
      'Blockthem',
      'Challenge me to a quick match of Blockthem!',
      window.location.origin,
    );
    state.modal = 'none';
    render();
  });
  root.querySelectorAll<HTMLElement>('[data-close-modal="1"]').forEach((ov) => {
    ov.addEventListener('click', (e) => {
      if (e.target === ov) {
        state.modal = 'none';
        render();
      }
    });
  });

  // Bots Modal (toggle active state in place so modal never re-renders or re-animates)
  root.querySelectorAll<HTMLButtonElement>('[data-bot-count]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.botCount = Number(btn.dataset.botCount);
      root.querySelectorAll<HTMLButtonElement>('[data-bot-count]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.difficulty = btn.dataset.diff as AIDifficulty;
      root.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      persistSettings();
    });
  });
  root.querySelector('#bots-start')?.addEventListener('click', startBotGame);

  // Personal Room Modal
  root.querySelector('#personal-create')?.addEventListener('click', async () => {
    try {
      usingP2P = false;
      await online.connect();
      online.createRoom();
    } catch {
      try {
        usingP2P = true;
        p2p.setProfile(state.profile);
        showToast('Creating P2P room…');
        await p2p.createRoom();
      } catch {
        usingP2P = false;
        playErrorSound();
        showToast('Could not create room');
      }
    }
  });
  const codeInput = root.querySelector<HTMLInputElement>('#input-room-code');
  codeInput?.addEventListener('input', () => {
    state.joinInput = codeInput.value.toUpperCase();
    codeInput.value = state.joinInput;
  });
  codeInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') root.querySelector<HTMLButtonElement>('#personal-join')?.click();
  });
  root.querySelector('#personal-join')?.addEventListener('click', async () => {
    const code = state.joinInput.trim().toUpperCase();
    if (!code) {
      showToast('Enter code');
      return;
    }
    try {
      usingP2P = false;
      await online.connect();
      online.joinRoom(code);
    } catch {
      try {
        usingP2P = true;
        p2p.setProfile(state.profile);
        showToast('Joining P2P room…');
        await p2p.joinRoom(code);
      } catch (err) {
        usingP2P = false;
        playErrorSound();
        const msg = err instanceof Error && err.message ? err.message : 'Room not found';
        showToast(msg.includes('Timed out') ? 'Timed out — host must keep room open' : 'Room not found — keep host tab open');
      }
    }
  });

  // Replay Viewer controls
  const exitReplay = () => {
    state.activeReplay = null;
    state.replayIndex = 0;
    state.screen = 'home';
    state.modal = 'none';
    render();
  };
  root.querySelector('#replay-back')?.addEventListener('click', exitReplay);
  root.querySelector('#replay-exit')?.addEventListener('click', exitReplay);
  root.querySelector('#replay-prev')?.addEventListener('click', () => {
    if (state.replayIndex > 0) {
      state.replayIndex -= 1;
      render();
    }
  });
  root.querySelector('#replay-next')?.addEventListener('click', () => {
    const total = state.activeReplay?.steps.length ?? 0;
    if (state.replayIndex < total) {
      state.replayIndex += 1;
      render();
    }
  });
  root.querySelector('#replay-share')?.addEventListener('click', () => {
    if (!state.activeReplay) return;
    void shareLink(
      `Blockthem Replay — ${state.activeReplay.title}`,
      `Watch this ${state.activeReplay.steps.length}-move game step by step!`,
      buildReplayShareUrl(state.activeReplay),
    );
  });
  root.querySelector('#replay-export')?.addEventListener('click', () => {
    if (!state.activeReplay) return;
    const blob = new Blob([exportReplayJson(state.activeReplay)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${state.activeReplay.id}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 3000);
    showToast('Downloaded JSON!');
  });

  // Saved Games (Replays) Modal
  root.querySelectorAll<HTMLButtonElement>('[data-replay-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.replayOpen;
      const found = state.savedReplays.find((r) => r.id === id);
      if (found) openReplayViewer(found);
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-replay-share]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.replayShare;
      const found = state.savedReplays.find((r) => r.id === id);
      if (!found) return;
      void shareLink(
        `Blockthem Replay — ${found.title}`,
        `Watch this ${found.steps.length}-move game step by step!`,
        buildReplayShareUrl(found),
      );
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-replay-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.replayDelete;
      if (!id) return;
      state.savedReplays = deleteReplayLocal(id);
      showToast('Deleted saved game');
      render();
    });
  });

  // Leaderboard Modal
  root.querySelector('#lb-refresh')?.addEventListener('click', fetchLiveLeaderboard);

  // Profile Modal (update in place so typing name and picking avatar never clobber each other)
  const profileNameInput = root.querySelector<HTMLInputElement>('#profile-name');
  profileNameInput?.addEventListener('input', () => {
    state.profile.name = profileNameInput.value.slice(0, 20);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextAvatar = btn.dataset.avatar || '🦊';
      state.profile.avatar = nextAvatar;
      root.querySelectorAll<HTMLButtonElement>('[data-avatar]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      const previewBadge = root.querySelector<HTMLElement>('.profile-preview .avatar-badge');
      if (previewBadge) {
        previewBadge.outerHTML = renderAvatarBadge(nextAvatar, 'lg');
      }
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-piece]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextPiece = btn.dataset.piece || 'orb';
      state.profile.piece = nextPiece;
      savePawnPiece(nextPiece);
      root.querySelectorAll<HTMLButtonElement>('[data-piece]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-wall-skin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextSkin = btn.dataset.wallSkin || 'owner';
      state.profile.wallSkin = nextSkin;
      saveWallSkin(nextSkin);
      root.querySelectorAll<HTMLButtonElement>('[data-wall-skin]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  root.querySelector('#profile-save')?.addEventListener('click', async () => {
    const name = (profileNameInput?.value || state.profile.name || '').trim().slice(0, 20) || 'Player';
    state.profile.name = name;
    savePawnPiece(state.profile.piece || 'orb');
    saveWallSkin(state.profile.wallSkin || 'owner');
    saveProfile(state.profile);
    online.setProfile(state.profile);
    state.modal = 'none';
    showToast('Saving profile…');
    render();
    const updated = await updateUserOnServer({
      playerId: state.profile.playerId,
      name,
      avatar: state.profile.avatar,
    });
    if (updated) {
      applyServerUser(updated);
      p2p.setProfile(state.profile);
      showToast('Profile saved');
      render();
    } else {
      showToast('Could not save profile');
    }
  });

  // Settings Modal
  root.querySelector('#set-sound')?.addEventListener('click', () => {
    setMuted(!isMuted());
    persistSettings();
    render();
  });
  root.querySelector('#set-hint')?.addEventListener('click', () => {
    state.showHint = !state.showHint;
    persistSettings();
    render();
  });
  root.querySelectorAll<HTMLButtonElement>('[data-set-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.difficulty = btn.dataset.setDiff as AIDifficulty;
      persistSettings();
      render();
    });
  });

  // Chat Modal
  root.querySelectorAll<HTMLButtonElement>('[data-quick-chat]').forEach((btn) => {
    btn.addEventListener('click', () => sendChatText(btn.dataset.quickChat || ''));
  });
  const chatInput = root.querySelector<HTMLInputElement>('#chat-input');
  const chatCount = root.querySelector<HTMLDivElement>('#chat-count');
  chatInput?.addEventListener('input', () => {
    state.chatDraft = chatInput.value.slice(0, MAX_CHAT_LEN);
    if (chatCount) chatCount.textContent = `${state.chatDraft.length}/${MAX_CHAT_LEN}`;
  });
  chatInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChatText(state.chatDraft);
  });
  root.querySelector('#chat-send')?.addEventListener('click', () => sendChatText(state.chatDraft));
}

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

const urlParams = new URLSearchParams(window.location.search);
const hasRoomDeepLink = urlParams.has('room');
const replayParam = urlParams.get('replay');
const sharedReplay = replayParam ? decodeReplayParam(replayParam) : null;
if (sharedReplay) {
  state.activeReplay = sharedReplay;
  state.replayIndex = 0;
  state.screen = 'replay';
  state.modal = 'none';
} else if (!state.isInstalled && !hasRoomDeepLink) {
  state.modal = 'install';
}

render();
void hydrateUserFromServer();

// Keep active presence updated every 5 min while tab is visible (protects free-tier quotas)
window.setInterval(() => {
  if (document.visibilityState === 'visible') {
    void sendPresenceHeartbeat(state.profile.playerId);
  }
}, 5 * 60_000);
void checkRoomDeepLink();
