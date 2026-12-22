# Pokerissimo engine

Run `npm run test:engine` at the workspace root for Vitest and V8 coverage. The shared library has no React, DOM, Node, clock or ambient randomness dependency. Import from `@poker/engine` after `npm run build:shared`.

## Authority and replay

```ts
import {
  applyAction,
  createState,
  cryptoRng,
  lobbyConfig,
  prepareDeal,
} from "@poker/engine";

const config = lobbyConfig("multiplayer", "holdem", 2);
const initial = createState(config, [
  { seat: 0, stack: 500 },
  { seat: 1, stack: 500 },
]);
const deal = prepareDeal(config, cryptoRng(globalThis.crypto));
const start = applyAction(initial, { type: "start", deal });
if (!start.ok) throw new Error(start.error);
const called = applyAction(start.value, {
  type: "move",
  seat: 0,
  action: { type: "call" },
});
if (!called.ok) throw new Error(called.error);
```

`createState` validates the configuration and roster, throwing on invalid construction. `applyAction(state, event)` returns `Result<State, EngineError>` without changing the input. Success contains `value`; failure contains `error`. Only use a state returned by the engine. Persist private deal inputs and events securely for deterministic replay; do not expose hands, stock, recycling permutations or future cards in public snapshots or logs.

Use Web Crypto on the trusted host. `cryptoRng` draws directly from the host CSPRNG, without a weak fallback. `shuffle` uses Fisher–Yates with unsigned 32-bit rejection sampling. Tests can supply a deterministic `Rng.uint32()` or a fixed complete deal. A valid permutation does **not** prove its origin: only the authority generates deals, derives the acting seat from an authenticated session, and supplies administrative events. Never accept `EngineAction` directly from the network.

## Transitions

- `start` accepts a private `deal` between hands. Funded online seats play clockwise; the lowest starts as dealer. The button rotates. Heads-up the button posts small blind and acts first preflop, last postflop. Surviving big blinds become the button when play becomes heads-up.
- `move` wraps a `seat` and public `Action`. Check only when free; fold or call only facing a bet. `bet.to` and `raise.to` are **street totals**, not increments. No-limit minimum opening bets are the big blind or Italian ante. A full raise sets the next minimum increment. Short all-ins reopen raising only once the cumulative increase reaches a full raise. Calls cap at the stack; no raising into a dry side pot.
- Hold’em takes optional dead antes, posts blinds, deals two cards each, then burns one before each of flop, turn and river. With no betting decisions left the board runs out automatically. The best five of seven win, including a board-only tie. A-2-3-4-5 is five-high; all kickers count and suits never break ties.
- Italian play takes the ante and deals five cards each. The first betting round and draw start left of the dealer. Each survivor, including all-ins, gets one `draw` with distinct zero-based `discardIndices`; `[]` stands pat. The final round starts with the last aggressor if eligible, otherwise clockwise from that position or left of the dealer if checked around. This is an open-betting house format: no qualifying opener, carried pots, buio, parol or delayed fourth replacement. Exchanges are immediate.
- `settle` resolves `showdown` once. A fold win completes automatically. Commitments include dead money. Uncalled excess is refunded, each side pot excludes folded seats, and ties split with odd chips awarded clockwise from the button's left per pot. `complete.awards` (the completed state's `awards` field) records the pots and winners; stacks already reflect payment.
- `presence` sets `online`, `disconnected` or `sittingOut`. Absent players skip new hands. During a hand they automatically check when free, fold facing a price or stand pat during the draw. All-in eligibility is preserved. Reconnecting restores control for future decisions. `rebuy` credits a positive safe integer `amount` to a `seat` only while waiting or complete. Hosts enforce play-chip budgets.

## Italian profiles and tie-breakers

The lobby's `rules: null` cannot deal. Set `rules: italianProfile(n)` on an Italian config for **n dealt-in players**, not table capacity. The chosen profile stays fixed until reconfigured. Use `italianProfile(n, true)` for all 52 cards. The stripped pack uses ranks `max(2, 11 − n)` through ace: 32 cards for four players, 36 for five, 40 for six. The floor at two extends play to ten. Insufficient packs are rejected. A full deck changes available cards, not ranking rules.

The profile follows [Pagat's Italian poker showdown rules](https://www.pagat.com/poker/variants/italian.html):

1. Strongest first: straight flush, quads, **flush**, full house, straight, trips, two pair, pair, high card. Override `strongestFirst` with a complete permutation. Compare rank groups and descending kickers first; a low ace sits immediately below the lowest retained rank (e.g. A-7-8-9-10 is ten-high).
2. `suitOrder` is hearts, diamonds, clubs, spades, strongest first. After equal ranks and kickers use the highest card's suit for high cards, flushes and straights (including straight flushes), or the best suit of the pair or **higher** pair, not the kicker. Matching trips or quads cannot occur in distinct five-card hands from one deck. Set `suitOrder: null` for equal-rank splits.
3. With `minimumBeatsMaximum: true`, the lowest straight flush beats the royal, which beats a medium, which beats the minimum. This does not apply to ordinary straights. If all three classes meet, split among the best of each class. Set `false` for ordinary linear ordering. `compareHands(a,b,rules)` returns positive for a win by `a`; **do not sort** cyclic comparisons. Use `winnerIndices` for each eligible set. Evaluate and compare with the same profile.
4. `maxDiscards` defaults to four in this profile and accepts 0–5. At ten seats only two cards initially remain. `capToStock` rejects exchanges larger than the stock. `recyclePriorDiscardsThenCap` adds previously discarded cards in an independent pre-shuffled order when needed, never the current player's own discards. Requests beyond available cards fail atomically, not silently truncated.
