# Blockthem Multiplayer Backend

Authoritative real-time WebSocket server for the **Blockthem** PWA.

## Quick Start

```bash
cd backend
npm install
npm start
```

Development with auto-reload:

```bash
npm run dev
```

Default endpoints:
- **Health check:** `http://localhost:8787/health`
- **WebSocket:** `ws://localhost:8787/ws`

## Environment Variables

Copy `.env.example` to `.env` (or pass env vars in your host):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `8787` | HTTP + WebSocket listen port |
| `ALLOWED_ORIGINS` | _(empty = allow all)_ | Comma-separated allowed browser origins for production |
| `ROOM_TTL_MS` | `1800000` | Cleanup TTL (ms) for incomplete/idle rooms |

## Files

- `src/server.js` — HTTP health server, WebSocket room manager, matchmaking queue, heartbeat, authoritative move broadcasting.
- `src/engine.js` — Pure 9×9 Blockthem rules engine (pawn moves, jump/diagonal rules, wall collision checks, BFS path-blocking validator).

## WebSocket Protocol

All messages are JSON objects with a `type` field.

### Client → Server
| `type` | Payload | Description |
| --- | --- | --- |
| `create_room` | — | Creates a private room with a 6-character code |
| `join_room` | `{ code: string }` | Joins an existing room by code |
| `quick_match` | — | Enters FIFO matchmaking queue (pairs automatically) |
| `cancel_queue` | — | Leaves matchmaking queue |
| `action` | `{ action: { type: 'move', row, col } \| { type: 'wall', row, col, orientation: 'h' \| 'v' } }` | Submits a move or wall placement |
| `rematch` | — | Votes for a rematch (swaps starting player when both agree) |
| `leave_room` | — | Leaves current room and notifies opponent |
| `ping` | — | Keepalive ping |

### Server → Client
| `type` | Description |
| --- | --- |
| `welcome` | `{ clientId }` on initial connection |
| `room_created` | `{ code, player: 0, state }` |
| `room_joined` | `{ code, player, state }` |
| `opponent_joined` | `{ state }` sent to host when player 2 joins |
| `match_found` | `{ code, player, state }` when quick-match pairs two players |
| `queued` | `{ position }` while waiting in matchmaking |
| `queue_cancelled` | Confirmation after cancelling queue |
| `state_update` | `{ code, state }` authoritative state broadcast after valid action |
| `rematch_requested` | `{ by }` when opponent asks for rematch |
| `rematch_started` | `{ state }` when both accept rematch |
| `opponent_left` | `{ reason }` if opponent disconnects or leaves |
| `error` | `{ message, code? }` for invalid actions or room errors |

## Deployment

Deploy `backend/` as a Node.js web service (e.g., Render, Railway, Fly.io, or a VPS) using `npm start`, then set `VITE_WS_URL=wss://your-backend-domain/ws` when building the frontend PWA.
