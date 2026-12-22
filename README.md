# Blockade (`blockthem`)

A minimal, warm wood & stone **Blockade** (9×9 *Quoridor*-style) strategy board game built as an installable Progressive Web App with real-time online multiplayer.

**Live:** https://blockade-pwa.hort-rama-eb.workers.dev

## Features

- **Play Online:** Random matchmaking via WebSockets with authoritative rules, **2-minute turn clocks**, and a **20-second disconnect reconnect window**.
- **Personal Rooms:** Private rooms for **2–4 players** with 6-character codes; host starts once 2+ players join (`Room full` at 4/4).
- **Play with Bots:** Choose **1, 2, or 3 bots** with Easy, Medium, or Hard difficulty.
- **Drag & Drop Walls:** Drag horizontal or vertical walnut walls directly onto the board with live green/red validity previews (mouse & touch).
- **Distinct Finish Zones:** Each active player's goal row/column is clearly color-coded.
- **Ephemeral Chat:** Quick predefined messages + free-text (max 200 chars), automatically destroyed when the game ends.
- **Live Leaderboard & Profile:** Persisted live online standings (SQLite in Durable Objects / JSON in Node backend) with custom name and avatar.
- **Installable PWA:** Offline-capable service worker, web manifest, and generated app icons.

## Project Structure

```text
src/
  components/   # Board, HomeScreen, LobbyScreen, GameScreen, Modals, WallDrag, Logo
  game/         # engine, ai, constants, storage, store, network, sound, types
  main.ts       # App coordinator
  styles.css    # Warm wood & stone theme
backend/        # Standalone Node.js WebSocket server (engine, rooms, leaderboard, config, server)
worker/         # Cloudflare Worker + BlockadeHub Durable Object (SQLite leaderboard)
public/         # PWA manifest, service worker, icons
```

## Local Development

Start the Node backend:

```bash
npm run backend:dev
```

Start the frontend PWA (proxies `/ws`, `/health`, and `/leaderboard` to `localhost:8787`):

```bash
npm run dev
```

## Build & Deploy (Cloudflare Workers)

```bash
npm run build
npx wrangler deploy
```
