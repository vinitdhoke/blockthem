import './styles.css';
import { renderGameScreen } from './components/GameScreen';
import { renderHomeScreen } from './components/HomeScreen';
import { renderLobbyScreen } from './components/LobbyScreen';
import { renderModal } from './components/Modals';
import { WallDragController } from './components/WallDrag';
import { chooseAIMove } from './game/ai';
import { MAX_CHAT_LEN, TURN_CLOCK_MS } from './game/constants';
import {
  applyAction,
  createInitialState,
  eliminatePlayer,
  validateWall,
} from './game/engine';
import { OnlineClient } from './game/network';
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
import { saveProfile, saveSettings } from './game/storage';
import { createAppState, formatClock } from './game/store';
import type {
  AIDifficulty,
  GameAction,
  GameState,
  LeaderboardEntry,
  RoomSnapshot,
  ServerMessage,
} from './game/types';

const state = createAppState();
const root = document.querySelector<HTMLDivElement>('#app')!;

let toastTimer: number | null = null;
let aiTimer: number | null = null;

const online = new OnlineClient(handleServerMessage, (status) => {
  state.connStatus = status;
});
online.setProfile(state.profile);

const wallDrag = new WallDragController(
  root,
  () => ({ game: state.game, canDrag: isMyTurn() }),
  (action) => executeAction(action),
);

// ---------- Helpers ----------

function isMyTurn(): boolean {
  if (state.game.winner !== null || state.aiThinking) return false;
  if (state.mode === 'bots') return state.game.turn === 0;
  if (state.mode === 'online') {
    return state.mySeat !== null && state.game.turn === state.mySeat;
  }
  return false;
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

function persistSettings(): void {
  saveSettings({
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
  if (next.winner !== null && (!prev || prev.winner === null)) {
    const mySeat = state.mode === 'online' ? state.mySeat : 0;
    if (mySeat !== null && next.winner === mySeat) playWinSound();
    else playLoseSound();
    return;
  }
  if (next.lastAction?.type === 'wall') playWallSound();
  else if (next.lastAction?.type === 'move') playMoveSound();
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

    if (state.mode === 'bots' && next === 0) {
      clearAiTimer();
      state.game = eliminatePlayer(state.game, turn, 'timeout');
      if (state.game.winner !== null) {
        clearChat();
        playWinSound();
      }
      render();
      if (state.game.winner === null && state.game.turn !== 0) {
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

function applyRoomSnapshot(room: RoomSnapshot, yourSeat?: number): void {
  const prevGame = state.room?.state ?? null;
  state.room = room;
  if (typeof yourSeat === 'number') state.mySeat = yourSeat;
  if (room.state) {
    state.game = room.state;
    state.timers = [...room.timers];
    state.lastClockTick = Date.now();
    if (room.state.winner !== null) clearChat();
    playFeedback(prevGame, room.state);
  }
}

function handleServerMessage(msg: ServerMessage): void {
  switch (msg.type) {
    case 'welcome':
      break;
    case 'leaderboard':
      state.leaderboard = msg.entries;
      state.leaderboardLoading = false;
      if (state.modal === 'leaderboard') render();
      break;
    case 'room_update':
      state.mode = 'online';
      state.queued = false;
      applyRoomSnapshot(msg.room, msg.yourSeat);
      state.screen = msg.room.status === 'waiting' ? 'lobby' : 'game';
      state.modal = 'none';
      render();
      break;
    case 'game_started':
      state.mode = 'online';
      state.queued = false;
      state.rematchRequested = false;
      clearChat();
      applyRoomSnapshot(msg.room, msg.yourSeat);
      state.screen = 'game';
      state.modal = 'none';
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
      state.queued = false;
      state.screen = 'home';
      render();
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
    const res = await fetch('/leaderboard');
    if (res.ok) {
      const data = (await res.json()) as { entries: LeaderboardEntry[] };
      state.leaderboard = Array.isArray(data.entries) ? data.entries : [];
      state.leaderboardLoading = false;
      render();
      return;
    }
  } catch {
    // fallback to WebSocket
  }
  try {
    await online.connect();
    online.getLeaderboard();
  } catch {
    state.leaderboardLoading = false;
    state.leaderboard = [];
    render();
  }
}

// ---------- Game Actions ----------

function startBotGame(): void {
  clearAiTimer();
  clearChat();
  const totalPlayers = state.botCount + 1;
  state.mode = 'bots';
  state.room = null;
  state.mySeat = 0;
  state.game = createInitialState(totalPlayers);
  state.timers = Array(totalPlayers).fill(TURN_CLOCK_MS);
  state.lastClockTick = Date.now();
  state.screen = 'game';
  state.modal = 'none';
  render();
}

function leaveToHome(): void {
  clearAiTimer();
  wallDrag.cancel();
  clearChat();
  if (state.mode === 'online') online.leaveRoom();
  state.room = null;
  state.mySeat = null;
  state.queued = false;
  state.rematchRequested = false;
  state.screen = 'home';
  state.modal = 'none';
  render();
}

function executeAction(action: GameAction): void {
  if (!isMyTurn()) return;

  if (state.mode === 'online') {
    if (action.type === 'wall') {
      const check = validateWall(state.game, action.row, action.col, action.orientation, state.game.turn);
      if (!check.valid) {
        playErrorSound();
        showToast(reasonText(check.reason));
        return;
      }
    }
    online.sendAction(action);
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
  if (state.game.winner !== null) clearChat();
  playFeedback(prev, result.state);
  render();

  if (state.game.winner === null && state.game.turn !== 0) {
    scheduleAIMove();
  }
}

function handleResign(): void {
  if (state.game.winner !== null) return;
  if (state.mode === 'online') {
    online.resign();
    return;
  }
  clearAiTimer();
  clearChat();
  state.game = eliminatePlayer(state.game, 0, 'resign');
  if (state.game.winner === null) {
    state.game.winner = state.game.turn;
    state.game.winReason = 'resign';
  }
  playErrorSound();
  render();
}

function sendChatText(raw: string): void {
  const text = raw.trim().slice(0, MAX_CHAT_LEN);
  if (!text || state.game.winner !== null) return;
  state.chatDraft = '';

  if (state.mode === 'online') {
    online.sendChat(text);
    return;
  }

  state.chatMessages.push({
    id: `${Date.now()}_${Math.random()}`,
    seat: 0,
    name: state.profile.name,
    avatar: state.profile.avatar,
    text,
    ts: Date.now(),
  });
  render();
}

function scheduleAIMove(): void {
  clearAiTimer();
  if (state.game.winner !== null || state.game.turn === 0) return;
  state.aiThinking = true;
  render();

  aiTimer = window.setTimeout(() => {
    const prev = state.game;
    const actor = state.game.turn;
    const action = chooseAIMove(state.game, state.difficulty);
    const result = applyAction(state.game, action, actor);
    state.aiThinking = false;
    aiTimer = null;
    if (result.ok) {
      state.game = result.state;
      state.lastClockTick = Date.now();
      if (state.game.winner !== null) clearChat();
      playFeedback(prev, result.state);
    }
    render();
    if (state.game.winner === null && state.game.turn !== 0) {
      scheduleAIMove();
    }
  }, 320);
}

// ---------- Render & Event Binding ----------

function render(): void {
  const screenHtml =
    state.screen === 'home'
      ? renderHomeScreen(state)
      : state.screen === 'lobby'
        ? renderLobbyScreen(state)
        : renderGameScreen(state, isMyTurn());

  root.innerHTML = screenHtml + renderModal(state);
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
  root.querySelector('#home-play-online')?.addEventListener('click', async () => {
    try {
      await online.connect();
      online.quickMatch();
    } catch {
      playErrorSound();
      showToast('Server offline');
    }
  });
  root.querySelector('#home-play-bots')?.addEventListener('click', () => {
    state.modal = 'bots';
    render();
  });
  root.querySelector('#home-personal-room')?.addEventListener('click', () => {
    state.modal = 'personal';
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
  root.querySelector('#lobby-cancel')?.addEventListener('click', () => {
    if (state.queued) online.cancelQueue();
    leaveToHome();
  });
  root.querySelector('#lobby-start')?.addEventListener('click', () => online.startRoom());

  // Game Header
  root.querySelector('#btn-home')?.addEventListener('click', leaveToHome);
  root.querySelector('#btn-copy-code')?.addEventListener('click', () => copyCode(state.room?.code ?? null));
  root.querySelector('#btn-chat')?.addEventListener('click', () => {
    state.unreadChat = false;
    state.modal = 'chat';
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
  root.querySelector('#btn-resign')?.addEventListener('click', handleResign);
  root.querySelector('#btn-restart')?.addEventListener('click', () => {
    if (state.mode === 'online') leaveToHome();
    else startBotGame();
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
  root.querySelector('#btn-win-home')?.addEventListener('click', leaveToHome);
  root.querySelector('#btn-rematch')?.addEventListener('click', () => {
    if (state.mode === 'online') {
      online.requestRematch();
      showToast('Rematch requested');
    } else {
      startBotGame();
    }
  });

  // Modal Close
  root.querySelector('#modal-close')?.addEventListener('click', () => {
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

  // Bots Modal
  root.querySelectorAll<HTMLButtonElement>('[data-bot-count]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.botCount = Number(btn.dataset.botCount);
      render();
    });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.difficulty = btn.dataset.diff as AIDifficulty;
      persistSettings();
      render();
    });
  });
  root.querySelector('#bots-start')?.addEventListener('click', startBotGame);

  // Personal Room Modal
  root.querySelector('#personal-create')?.addEventListener('click', async () => {
    try {
      await online.connect();
      online.createRoom();
    } catch {
      playErrorSound();
      showToast('Server offline');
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
      await online.connect();
      online.joinRoom(code);
    } catch {
      playErrorSound();
      showToast('Server offline');
    }
  });

  // Leaderboard Modal
  root.querySelector('#lb-refresh')?.addEventListener('click', fetchLiveLeaderboard);

  // Profile Modal
  root.querySelectorAll<HTMLButtonElement>('[data-avatar]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.profile.avatar = btn.dataset.avatar || '●';
      render();
    });
  });
  root.querySelector('#profile-save')?.addEventListener('click', () => {
    const nameInput = root.querySelector<HTMLInputElement>('#profile-name');
    state.profile.name = (nameInput?.value || '').trim().slice(0, 20) || 'Player';
    saveProfile(state.profile);
    online.setProfile(state.profile);
    state.modal = 'none';
    showToast('Profile saved');
    render();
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

render();
