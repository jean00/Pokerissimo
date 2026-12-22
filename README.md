# Pokerissimo

A browser poker **waiting-room scaffold** for play chips, with a standalone [game engine](./packages/engine/README.md). Choose Texas Hold’em or Poker all’italiana, 2–10 seats, and local CPU or multiplayer. The UI and WebSocket lobby do not yet run hands or CPU strategies.

## Run locally

Use Node.js 22.18+ and npm (tested with Node 26 and npm 11). From the workspace root:

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open http://localhost:5173. The default local table has six seats. Change the settings and choose **Open table**. To test multiplayer, open a second tab and select the same game and seat count in multiplayer mode. Closing the tab releases its seat. Reopen the table manually after a disconnect.

Vite proxies `/ws` to `127.0.0.1:8787`. Both ports must be free. The dev command builds shared libraries, watches their sources and starts both apps. Stop it with Ctrl+C before running the standalone browser tests.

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
packages/protocol/src/  messages.ts, index.ts
apps/server/src/        index.ts, tables.ts
apps/web/src/           main.tsx, App.tsx, store.ts, styles.css
                        adapters/{local,websocket}.ts
                        table/{Table,Seat,ActionLog}.tsx
e2e/                    shell.spec.ts
```

- **Engine:** No browser, network, clock or random inputs. `@poker/engine` exports `GameMode`, `TableConfig`, `PlayerSeat`, `Card`, `HandRank`, `Action`, `Pot` and `TableSnapshot` as strict Zod schemas and inferred readonly TypeScript types. Use `.parse()` on external data and `import type` for compile-time use. Seats are zero-based; chips are safe integers. Bet/raise `to` is the total for the street. An empty draw stands pat. Pots are ordered main first, then side pots.
- **Variants:** Lobby stacks are 1,000 chips. Hold’em is no-limit with 5/10 blinds. Italian five-card draw has a 5-chip ante and `rules: null` (waiting only). Explicitly choose an engine profile before dealing; see [deck options and showdown rules](./packages/engine/README.md).
- **Protocol/server:** Version 1 JSON over WebSocket. One in-memory room per variant and capacity. The Node process serializes joins and departures synchronously, binds seats to sockets and publishes a revisioned view per viewer. Public seats contain counts, not hands. Action requests carry table ID, request ID and expected revision; stale or unsupported actions return errors. Empty rooms are deleted; restarting loses all rooms. Player IDs are seat-local, not authenticated identities.
- **Web:** React, Vite and Tailwind. Zustand holds the selected configuration only. The local adapter creates waiting seats immediately; the network adapter never predicts server state. Keyboard controls, live table status, labeled suit shapes, reduced motion, memoized seats and a 50-entry log support the table shell.

## Before extending

When connecting the engine, generate deals on the authority. Never send private engine state or deal data to the browser or CPU players. Give each player only their own projected view.

This is a loopback development server, not a public service. For deployment serve the built web assets over HTTPS, proxy WSS with explicit trusted origins, apply response security headers including CSP and HSTS, and add authentication, rate limits and recovery. The development CSP pins the React Refresh preamble; review that hash when upgrading the plugin. For multiple server processes, route each room to one authoritative writer and persist revisions and request IDs before supporting replay.
