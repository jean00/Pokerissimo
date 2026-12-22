import { z } from "zod";
import { Action } from "./actions.ts";
import { type Card, unique } from "./cards.ts";
import { cardId, Deal, matchesDeck } from "./deck.ts";
import { evaluateHoldem, evaluateItalian, winnerIndices } from "./evaluator.ts";
import { Chips, TableConfig } from "./rules.ts";
import type { Pot, TableSnapshot } from "./table.ts";

const seat = z.int().min(0).max(9);
const presence = z.enum(["online", "disconnected", "sittingOut"]);
const Entry = z.strictObject({
  seat,
  stack: Chips,
  presence: presence.default("online"),
});
export const EngineAction = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("start"), deal: Deal }),
  z.strictObject({ type: z.literal("move"), seat, action: Action }),
  z.strictObject({ type: z.literal("presence"), seat, presence }),
  z.strictObject({ type: z.literal("rebuy"), seat, amount: Chips.positive() }),
  z.strictObject({ type: z.literal("settle") }),
]);
export type EngineAction = z.infer<typeof EngineAction>;
export type EngineError =
  | "invalid_action"
  | "unknown_seat"
  | "wrong_phase"
  | "not_your_turn"
  | "not_enough_players"
  | "invalid_deal"
  | "illegal_bet"
  | "illegal_draw"
  | "chip_overflow";
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

interface Player extends z.output<typeof Entry> {
  hand: Card[];
  folded: boolean;
  streetBet: number;
  committed: number;
  actedAt: number | null;
  drawn: boolean;
}
interface Game {
  config: TableConfig;
  players: Player[];
  phase: TableSnapshot["phase"];
  dealer: number;
  lastBigBlind: number | null;
  turn: number | null;
  price: number;
  minRaise: number;
  aggressor: number | null;
  board: Card[];
  stock: Card[];
  discards: Card[];
  recycling: Deal["recycling"];
  awards: (Pot & { winners: number[] })[];
}
/** Private authority state, never a client snapshot. */
export type State = Readonly<
  Omit<Game, "players" | "board" | "stock" | "discards" | "awards">
> & {
  readonly players: readonly Readonly<
    Omit<Player, "hand"> & { hand: readonly Card[] }
  >[];
  readonly board: readonly Card[];
  readonly stock: readonly Card[];
  readonly discards: readonly Card[];
  readonly awards: readonly (Pot & { readonly winners: readonly number[] })[];
};

/** Reset all per-hand bookkeeping while preserving bankroll and presence. */
function reset({ seat, stack, presence }: z.output<typeof Entry>): Player {
  return {
    seat,
    stack,
    presence,
    hand: [],
    folded: false,
    streetBet: 0,
    committed: 0,
    actedAt: null,
    drawn: false,
  };
}

/** Validate the initial trusted table once; invalid construction throws before play. */
export function createState(
  config: TableConfig,
  entries: readonly z.input<typeof Entry>[],
): State {
  const parsed = TableConfig.parse(config);
  const players = z
    .array(Entry)
    .max(parsed.maxPlayers)
    .parse(entries)
    .sort((a, b) => a.seat - b.seat);
  if (
    !unique(players.map((p) => p.seat)) ||
    players.some((p) => p.seat >= parsed.maxPlayers) ||
    !Number.isSafeInteger(players.reduce((n, p) => n + p.stack, 0))
  )
    throw new RangeError("Invalid seats or stacks");
  return {
    config: parsed,
    players: players.map(reset),
    phase: "waiting",
    dealer: -1,
    lastBigBlind: null,
    turn: null,
    price: 0,
    minRaise: 0,
    aggressor: null,
    board: [],
    stock: [],
    discards: [],
    recycling: [],
    awards: [],
  };
}

/** Seats are sorted; rotation also handles gaps and absent buttons. */
function clockwise(players: Player[], after: number) {
  return [
    ...players.filter((p) => p.seat > after),
    ...players.filter((p) => p.seat <= after),
  ];
}

/** A player with no chips remains eligible to draw and win. */
function live(p: Player) {
  return p.hand.length > 0 && !p.folded;
}

/** Antes are dead money and do not reduce the price of calling. */
function pay(p: Player, amount: number, dead = false) {
  const paid = Math.min(amount, p.stack);
  p.stack -= paid;
  p.committed += paid;
  if (!dead) p.streetBet += paid;
}

/** Return unmatched excess before splitting the remaining contributions into layers. */
function settle(g: Game) {
  const order = clockwise(g.players, g.dealer);
  const active = order.filter(live);
  const rules = g.config.variant === "italiana" ? g.config.rules : null;
  const ranks = new Map(
    active.map((p) => [
      p.seat,
      active.length === 1
        ? null
        : rules
          ? evaluateItalian(p.hand, rules)
          : evaluateHoldem([...p.hand, ...g.board]),
    ]),
  );
  const levels = [...new Set(order.map((p) => p.committed))]
    .filter(Boolean)
    .sort((a, b) => a - b);
  let previous = 0;
  const pots: { amount: number; eligible: Player[] }[] = [];
  for (const level of levels) {
    const contributors = order.filter((p) => p.committed >= level);
    const amount = (level - previous) * contributors.length;
    previous = level;
    if (contributors.length === 1) {
      contributors[0]!.stack += amount;
      continue;
    }
    const eligible = contributors.filter(live);
    const last = pots.at(-1);
    // Folded contribution boundaries must not generate extra odd chips.
    if (last && last.eligible.length === eligible.length) last.amount += amount;
    else pots.push({ amount, eligible });
  }
  for (const { amount, eligible } of pots) {
    const winners =
      eligible.length === 1
        ? eligible
        : winnerIndices(
            eligible.map((p) => ranks.get(p.seat)!),
            rules ?? undefined,
          ).map((i) => eligible[i]!);
    winners.forEach((p, i) => {
      p.stack +=
        Math.floor(amount / winners.length) +
        Number(i < amount % winners.length);
    });
    g.awards.push({
      amount,
      eligibleSeats: eligible.map((p) => p.seat),
      winners: winners.map((p) => p.seat),
    });
  }
  for (const p of order) p.committed = p.streetBet = 0;
  g.turn = null;
  g.phase = "complete";
  g.price = 0;
}

/** Advance past finished betting streets, including automatic all-in runouts. */
function advance(g: Game, after: number) {
  g.turn = null;
  const remaining = g.players.filter(live);
  if (remaining.length === 1) return settle(g);
  const funded = remaining.filter((p) => p.stack > 0);
  // A nominal full blind stops applying once nobody can contest the excess.
  if (funded.length <= 1)
    g.price = Math.max(...remaining.map((p) => p.streetBet));
  const order = clockwise(remaining, after);
  const next =
    g.phase === "draw"
      ? order.find((p) => !p.drawn)
      : order.find(
          (p) =>
            p.stack &&
            (p.streetBet < g.price ||
              (funded.length > 1 && p.actedAt === null)),
        );
  if (next) {
    if (next.presence === "online") {
      g.turn = next.seat;
      return;
    }
    if (g.phase === "draw") next.drawn = true;
    else if (next.streetBet < g.price) next.folded = true;
    else next.actedAt = g.price;
    return advance(g, next.seat);
  }
  for (const p of g.players) {
    p.streetBet = 0;
    p.actedAt = null;
  }
  g.price = 0;
  g.minRaise =
    g.config.variant === "holdem" ? g.config.bigBlind : g.config.ante;
  if (g.phase === "river" || g.phase === "afterDraw") {
    g.phase = "showdown";
    return;
  }
  let cursor = g.dealer;
  if (g.phase === "beforeDraw") g.phase = "draw";
  else if (g.phase === "draw") {
    g.phase = "afterDraw";
    if (g.aggressor !== null) cursor = g.aggressor - 1;
  } else {
    g.phase =
      g.phase === "preflop" ? "flop" : g.phase === "flop" ? "turn" : "river";
    g.stock.shift();
    g.board.push(...g.stock.splice(0, g.phase === "flop" ? 3 : 1));
  }
  advance(g, cursor);
}

/** Rotate the button among funded, present players and deal clockwise. */
function start(g: Game, deal: Deal): EngineError | void {
  const config = g.config;
  g.players = g.players.map(reset);
  const playing = g.players.filter((p) => p.stack && p.presence === "online");
  if (playing.length < 2) return "not_enough_players";
  const holdem = config.variant === "holdem";
  const count = holdem ? 2 : 5;
  if (
    (!holdem && !config.rules) ||
    !matchesDeck(config, deal) ||
    playing.length * count > deal.cards.length
  ) {
    return "invalid_deal";
  }
  g.stock = [...deal.cards];
  g.recycling = deal.recycling;
  g.board = [];
  g.awards = [];
  g.discards = [];
  g.aggressor = null;
  g.dealer = clockwise(playing, g.dealer)[0]!.seat;
  // When a table becomes heads-up, avoid charging a surviving big blind twice.
  if (
    holdem &&
    playing.length === 2 &&
    g.lastBigBlind !== null &&
    playing.some((p) => p.seat === g.lastBigBlind)
  ) {
    g.dealer = g.lastBigBlind;
  }
  const order = clockwise(playing, g.dealer);
  for (const p of order) pay(p, config.ante ?? 0, true);
  for (let i = 0; i < count; i++)
    for (const p of order) p.hand.push(g.stock.shift()!);
  let cursor = g.dealer;
  if (holdem) {
    const headsUp = order.length === 2;
    const small = order[headsUp ? 1 : 0]!;
    const big = order[headsUp ? 0 : 1]!;
    pay(small, config.smallBlind);
    pay(big, config.bigBlind);
    g.lastBigBlind = big.seat;
    cursor = big.seat;
    g.phase = "preflop";
    g.price = g.minRaise = config.bigBlind;
  } else {
    g.phase = "beforeDraw";
    g.minRaise = config.ante;
  }
  advance(g, cursor);
}

/** Recycle only previous discards, never the current player's own cards. */
function draw(
  g: Game,
  p: Player,
  indices: readonly number[],
  max: number,
): EngineError | void {
  if (indices.length > max) return "illegal_draw";
  if (indices.length > g.stock.length) {
    const priority = g.recycling[p.seat];
    if (!priority || indices.length > g.stock.length + g.discards.length)
      return "illegal_draw";
    const ids = new Set(g.discards.map(cardId));
    g.stock.push(...priority.filter((c) => ids.has(cardId(c))));
    g.discards = [];
  }
  for (const i of indices) {
    g.discards.push(p.hand[i]!);
    p.hand[i] = g.stock.shift()!;
  }
  p.drawn = true;
}

/** Enforce street-total sizing and cumulative reopening after short all-ins. */
function move(g: Game, p: Player, action: Action): EngineError | void {
  if (g.phase === "draw" && g.config.variant === "italiana") {
    if (action.type !== "draw") return "illegal_draw";
    return draw(g, p, action.discardIndices, g.config.rules!.maxDiscards);
  }
  const due = g.price - p.streetBet;
  if (action.type === "draw") return "wrong_phase";
  if (action.type === "fold") {
    if (!due) return "illegal_bet";
    p.folded = true;
    return;
  }
  if (action.type === "check") {
    if (due) return "illegal_bet";
  } else if (
    action.type === "call" ||
    (action.type === "allIn" && p.stack <= due)
  ) {
    if (!due) return "illegal_bet";
    pay(p, due);
  } else {
    const maximum = p.streetBet + p.stack;
    const target = "to" in action ? action.to : maximum;
    const increment = target - g.price;
    if (
      (action.type === "bet" && g.price > 0) ||
      (action.type === "raise" && !g.price) ||
      target > maximum ||
      increment <= 0 ||
      (increment < g.minRaise && target !== maximum) ||
      (p.actedAt !== null && g.price - p.actedAt < g.minRaise) ||
      !g.players.some((other) => other !== p && live(other) && other.stack)
    )
      return "illegal_bet";
    pay(p, target - p.streetBet);
    g.minRaise = Math.max(g.minRaise, increment);
    g.price = target;
    g.aggressor = p.seat;
  }
  p.actedAt = g.price;
}

/** Only the authority supplies administrative events and binds moves to seats. */
function transition(g: Game, event: EngineAction): EngineError | void {
  const idle = g.phase === "waiting" || g.phase === "complete";
  if (event.type === "start")
    return idle ? start(g, event.deal) : "wrong_phase";
  if (event.type === "settle")
    return g.phase === "showdown" ? settle(g) : "wrong_phase";
  const p = g.players.find((player) => player.seat === event.seat);
  if (!p) return "unknown_seat";
  if (event.type === "rebuy") {
    if (!idle) return "wrong_phase";
    if (
      !Number.isSafeInteger(
        g.players.reduce((sum, player) => sum + player.stack, event.amount),
      )
    )
      return "chip_overflow";
    p.stack += event.amount;
  } else if (event.type === "presence") {
    p.presence = event.presence;
    if (g.turn === p.seat && p.presence !== "online") advance(g, p.seat - 1);
  } else {
    if (g.turn !== p.seat) return "not_your_turn";
    const error = move(g, p, event.action);
    if (error) return error;
    advance(g, p.seat);
  }
}

/** Pure transition. Only a private working copy can be mutated, even on error. */
export function applyAction(
  state: State,
  action: EngineAction,
): Result<State, EngineError> {
  const event = EngineAction.safeParse(action);
  if (!event.success) return { ok: false, error: "invalid_action" };
  const game: Game = {
    ...state,
    players: state.players.map((p) => ({ ...p, hand: [...p.hand] })),
    stock: [...state.stock],
    board: [...state.board],
    discards: [...state.discards],
    awards: state.awards.map((a) => ({ ...a, winners: [...a.winners] })),
  };
  const error = transition(game, event.data);
  return error ? { ok: false, error } : { ok: true, value: game };
}
