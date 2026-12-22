# Pokerissimo

Play Texas Hold’em or Poker all’italiana with play chips, locally against CPUs or with 2–10 people over WebSocket. Both modes share the same [game engine](./packages/engine/README.md) and table session.

## Run locally

Use Node.js 22.18+ and npm (tested with Node 26 and npm 11). From the workspace root:

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open http://localhost:5173. Select the game, mode and seat count, then **Open table**. For multiplayer, open another tab with the same game and capacity. The first seated player hosts. Use **Host settings** between hands to change blinds (Italian: ante) or the turn clock (5–120 seconds). Choose **Deal hand** when at least two funded players are connected. For Italian play, choose a stripped or 52-card deck when dealing.

- Full rooms admit spectators. Choose **Take seat** after a vacancy opens. Mid-hand arrivals wait for the next deal. **Leave seat** switches to watching; an active seat is not reassigned until its commitments are settled. Host control passes to the longest-seated remaining player on departure.
- A broken socket reserves the seat for 30 seconds from detection. The client automatically retries with a private in-memory token. The clock keeps running: timeout checks when free, folds to a bet, or stands pat in the draw. Closing or reloading the page loses the token; the seat expires after grace. Use **Leave seat** before closing for immediate departure.
- After showdown, live hands are visible for three seconds, then payouts replace the reveal. Folded cards are never shown to opponents. A busted human can rebuy between hands; busted CPUs refill automatically.

Vite proxies `/ws` to `127.0.0.1:8787`. Both ports must be free. The dev command builds shared libraries, watches their sources and starts both apps. Stop it with Ctrl+C before running standalone browser tests, or use `POKER_REUSE_DEV=1 npm run test:e2e` on an otherwise unused development stack.

| Root script | Purpose |
| --- | --- |
| `npm run build:shared` | Compile engine and protocol in dependency order |
| `npm run typecheck` | Check strict workspace projects, tests and tooling |
| `npm test` | Vitest contract/property checks and real WebSocket integration tests |
| `npm run test:engine` | Engine unit/property tests with 100% thresholds for lines, statements, functions and branches |
| `npm run build` | Compile shared libraries, server and production web assets |
| `npm run test:e2e` | Start the dev stack and run Chromium keyboard, multiplayer and layout checks |

## Layout and boundaries

```text
packages/engine/src/    cards.ts, rules.ts, actions.ts, table.ts, deck.ts, evaluator.ts, game.ts, index.ts
packages/protocol/src/  messages.ts, session.ts, index.ts
apps/server/src/        index.ts, tables.ts
apps/web/src/           main.tsx, App.tsx, store.ts, styles.css
                        adapters/{client,local,websocket,bots}.ts
                        table/{Table,Seat,ActionLog,Controls}.tsx
e2e/                    shell.spec.ts
```

- **Engine:** No browser, network, clock or random inputs. `@poker/engine` exports `GameMode`, `TableConfig`, `PlayerSeat`, `Card`, `HandRank`, `Action`, `Pot` and `TableSnapshot` as strict Zod schemas and inferred readonly TypeScript types. Use `.parse()` on external data and `import type` for compile-time use. Seats are zero-based; chips are safe integers. Bet/raise `to` is the total for the street. An empty draw stands pat. Pots are ordered main first, then side pots.
- **Variants:** Lobby stacks are 1,000 chips. Hold’em is no-limit with 5/10 blinds. Italian five-card draw has a 5-chip ante and `rules: null` (waiting only). Explicitly choose an engine profile before dealing; see [deck options and showdown rules](./packages/engine/README.md).
- **Authority:** The server owns one in-memory `TableSession` per variant and capacity. It generates deals, binds seats to connections, validates turns and wagers through the reducer, and sends each viewer an allowlisted projection. No deck, session token or private opponent hand is included in a snapshot. The UI never predicts network state. The live pot shows total committed chips; settlement reports individual pots and winning seats.
- **Transport:** Version 1 JSON over `/ws`. A `join` with variant, capacity and optional token receives a private `welcome` and full snapshot. A `command` carries table ID, expected revision and a per-session `seq` starting at 1. One command can be outstanding. After reconnect, the client resends the same envelope; the server replays its cached receipt without applying it twice. A reused sequence with different content or a gap is rejected. A stale revision returns a fresh view and an error, not a speculative retry. Heartbeats detect half-open sockets. Empty rooms and expired tokens are discarded; restarting the process loses all sessions.
- **Web:** `TableClient.connect(config, events)`, `send(command)` and `close()` are implemented by `LocalCpuClient` and `MultiplayerClient`. React renders the same controls and validated views in both modes. Zustand holds the selected configuration only.
- **CPU:** `LocalCpuClient` accepts a nonempty list of `BotStrategy` functions, rotating through `tight-passive`, `aggressive` and `caller` by default. Each receives only its projected `View` and returns an engine `Action`. Estimates use made-hand strength, pot odds and draw potential, not exact equity. Italian bots preserve made combinations and consider matched ranks, four-flushes and straight draws within the available discard limit.

## Before extending

This is a loopback development server, not a public service. Resume tokens are bearer credentials, not account authentication. For deployment serve the built web assets over HTTPS, proxy WSS with explicit trusted origins, apply response security headers including CSP and HSTS, and add authentication, rate limits and recovery. The development CSP pins the React Refresh preamble; review that hash when upgrading the plugin. For multiple server processes, route each room to one authoritative writer and persist revisions, sequence numbers and receipts atomically with state.
