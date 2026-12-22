import { expect, test } from "vitest";
import * as fc from "fast-check";
import {
  applyAction,
  cardId,
  createState,
  italianProfile,
  lobbyConfig,
  type Action,
  type EngineAction,
  type State,
  TableConfig,
} from "../src/index.ts";
import { cards, deal } from "./fixtures.ts";

const holdem = lobbyConfig("cpu", "holdem", 10);
const italian = {
  mode: "cpu",
  maxPlayers: 10,
  startingStack: 100,
  variant: "italiana",
  ante: 5,
  rules: italianProfile(4),
} as const;
const call = { type: "call" } as const;
const check = { type: "check" } as const;
const all = { type: "allIn" } as const;
const fold = { type: "fold" } as const;
const pat = { type: "draw", discardIndices: [] } as const;

/** Reject any unexpected transition failure at its source. */
function step(s: State, event: EngineAction) {
  const result = applyAction(s, event);
  if (!result.ok) throw new Error(`${s.phase} ${event.type}: ${result.error}`);
  return result.value;
}

/** Deal to seats 0 through N-1; the first button is seat zero. */
function start(config: TableConfig, stacks: number[], prefix?: string) {
  return step(
    createState(
      config,
      stacks.map((stack, seat) => ({ seat, stack })),
    ),
    { type: "start", deal: deal(config, prefix) },
  );
}

/** Submit moves in current turn order. */
function play(s: State, ...actions: Action[]) {
  return actions.reduce(
    (state, action) => step(state, { type: "move", seat: state.turn!, action }),
    s,
  );
}

/** Exercise rejection without permitting partial writes. */
function reject(s: State, event: EngineAction, error: string) {
  const before = JSON.stringify(s);
  expect(applyAction(s, event)).toEqual({ ok: false, error });
  expect(JSON.stringify(s)).toBe(before);
}

test("heads-up button, dead antes, big blind option, burn cards and rotation", () => {
  const config = TableConfig.parse({ ...holdem, ante: 2 });
  const s = start(config, [100, 100], "Ac Kh Qd Js 2d 3s 4h 5c 6d 7c 8d 9h");
  expect(s).toMatchObject({
    dealer: 0,
    turn: 0,
    price: 10,
    players: [
      { hand: cards("Kh Js"), streetBet: 5, committed: 7 },
      { hand: cards("Ac Qd"), streetBet: 10, committed: 12 },
    ],
  });
  const before = JSON.stringify(s);
  const option = play(s, call);
  expect(option.turn).toBe(1);
  const flop = play(option, check);
  expect(flop).toMatchObject({
    phase: "flop",
    turn: 1,
    board: cards("3s 4h 5c"),
  });
  const turn = play(flop, check, { type: "bet", to: 15 }, call);
  expect(turn).toMatchObject({
    phase: "turn",
    turn: 1,
    board: cards("3s 4h 5c 7c"),
  });
  const river = play(turn, check, check);
  expect(river).toMatchObject({
    phase: "river",
    board: cards("3s 4h 5c 7c 9h"),
  });
  const finished = step(play(river, check, check), { type: "settle" });
  expect(finished.awards).toEqual([
    { amount: 54, eligibleSeats: [1, 0], winners: [1] },
  ]);
  expect(step(finished, { type: "start", deal: deal(config) })).toMatchObject({
    dealer: 1,
    turn: 1,
  });
  expect(JSON.stringify(s)).toBe(before);
  expect(play(s, call, check)).toEqual(flop);
});

test("all-ins, three nested pots and uncalled remainder returned to the deepest stack", () => {
  const s = start(
    holdem,
    [25, 50, 80, 100],
    "Kh Qh Jh Ah Kc Qc Jc Ac 4d 2d 3s 7c 5s 8d 6s Th",
  );
  expect(s.turn).toBe(3);
  const showdown = play(s, all, call, all, call);
  expect(showdown.phase).toBe("showdown");
  const end = step(showdown, { type: "settle" });
  expect(end.awards).toEqual([
    { amount: 100, eligibleSeats: [1, 2, 3, 0], winners: [0] },
    { amount: 75, eligibleSeats: [1, 2, 3], winners: [1] },
    { amount: 60, eligibleSeats: [2, 3], winners: [2] },
  ]);
  expect(end.players.map((p) => p.stack)).toEqual([100, 75, 60, 20]);
});

test("board plays: folded money counts, odd chip goes left of button", () => {
  const s = start(
    { ...holdem, ante: 1 },
    [50, 50, 50],
    "2d 3d 4d 5d 6d 7d 8d Th Jh Qh 9d Kh Td Ah",
  );
  const end = step(
    play(s, fold, call, check, check, check, check, check, check, check),
    { type: "settle" },
  );
  expect(end.awards).toEqual([
    { amount: 23, eligibleSeats: [1, 2], winners: [1, 2] },
  ]);
  expect(end.players.map((p) => p.stack)).toEqual([49, 51, 50]);
});

test("a short raise does not reopen action but cumulative short raises do", () => {
  const short = play(
    start(holdem, [100, 25, 100]),
    { type: "raise", to: 20 },
    all,
    call,
  );
  expect(short).toMatchObject({ turn: 0, minRaise: 10, price: 25 });
  reject(short, { type: "move", seat: 0, action: all }, "illegal_bet");
  expect(play(short, call).phase).toBe("flop");
  const reopened = play(
    start(holdem, [25, 30, 100, 100]),
    { type: "raise", to: 20 },
    all,
    all,
    call,
  );
  expect(play(reopened, { type: "raise", to: 40 }).price).toBe(40);
});

test("short blinds run out automatically; lone funded player cannot raise into a dry pot", () => {
  expect(start(holdem, [100, 3]).phase).toBe("showdown");
  const short = start(holdem, [100, 100, 3]);
  expect(short.price).toBe(10);
  expect(play(short, fold).phase).toBe("showdown");
  const s = start(holdem, [100, 8]);
  expect(s.price).toBe(8);
  reject(s, { type: "move", seat: 0, action: all }, "illegal_bet");
  expect(play(s, call).phase).toBe("showdown");
});

test("Italian cycle splits the actual pot independently of deal order", () => {
  const s = start(
    italian,
    [100, 100, 100],
    "As 8d Th 7s 9d Jh 8s Td Qh 9s Jd Kh Ts Qd Ah",
  );
  const showdown = play(
    s,
    check,
    check,
    check,
    pat,
    pat,
    pat,
    check,
    check,
    check,
  );
  const result = step(showdown, { type: "settle" });
  expect(result.awards).toEqual([
    { amount: 15, eligibleSeats: [1, 2, 0], winners: [1, 2, 0] },
  ]);
  expect(result.players.map((p) => p.stack)).toEqual([100, 100, 100]);
});

test("three-handed to heads-up does not force consecutive big blinds", () => {
  const ended = play(start(holdem, [100, 100, 100]), fold, fold);
  const two = step(ended, {
    type: "presence",
    seat: 0,
    presence: "sittingOut",
  });
  const next = step(two, { type: "start", deal: deal(holdem) });
  expect(next).toMatchObject({ dealer: 2, turn: 2, lastBigBlind: 1 });
  expect(next.players.map((p) => p.streetBet)).toEqual([0, 10, 5]);
});

test("seat presence, skipping empty stacks, fold win, rebuy and reconnect", () => {
  const empty = createState(holdem, [
    { seat: 0, stack: 30 },
    { seat: 1, stack: 0 },
    { seat: 2, stack: 40, presence: "sittingOut" },
    { seat: 6, stack: 45, presence: "disconnected" },
  ]);
  const begin = { type: "start", deal: deal(holdem) } as const;
  reject(empty, begin, "not_enough_players");
  const active = step(
    step(empty, { type: "rebuy", seat: 1, amount: 20 }),
    begin,
  );
  expect(active.players.map((p) => p.hand.length)).toEqual([2, 2, 0, 0]);
  const end = step(active, {
    type: "presence",
    seat: 0,
    presence: "disconnected",
  });
  expect(end.phase).toBe("complete");
  expect(end.players.map((p) => p.stack)).toEqual([25, 25, 40, 45]);
  const restored = step(end, { type: "presence", seat: 6, presence: "online" });
  expect(step(restored, begin).turn).toBe(1);
  const waiting = step(active, {
    type: "presence",
    seat: 1,
    presence: "sittingOut",
  });
  expect(play(waiting, call).turn).toBe(0);
});

test("strict move legality and administrative boundaries", () => {
  expect(() =>
    createState(holdem, [
      { seat: 0, stack: 1 },
      { seat: 0, stack: 2 },
    ]),
  ).toThrow();
  expect(() =>
    createState(lobbyConfig("cpu", "holdem", 2), [{ seat: 2, stack: 10 }]),
  ).toThrow();
  expect(() =>
    createState(holdem, [
      { seat: 1, stack: Number.MAX_SAFE_INTEGER },
      { seat: 2, stack: 1 },
    ]),
  ).toThrow();
  const s = start(holdem, [100, 100]);
  reject(s, { type: "start", deal: deal(holdem) }, "wrong_phase");
  reject(s, { type: "settle" }, "wrong_phase");
  reject(s, { type: "rebuy", seat: 0, amount: 1 }, "wrong_phase");
  reject(s, { type: "rebuy", seat: 0, amount: -1 }, "invalid_action");
  reject(s, { type: "move", seat: 4, action: call }, "unknown_seat");
  reject(s, { type: "move", seat: 1, action: check }, "not_your_turn");
  reject(s, { type: "move", seat: 0, action: pat }, "wrong_phase");
  reject(
    play(s, fold),
    { type: "rebuy", seat: 1, amount: Number.MAX_SAFE_INTEGER },
    "chip_overflow",
  );
  for (const action of [
    check,
    { type: "bet", to: 20 },
    { type: "raise", to: 10 },
    { type: "raise", to: 19 },
    { type: "raise", to: 101 },
  ] as const) {
    reject(s, { type: "move", seat: 0, action }, "illegal_bet");
  }
  const flop = play(s, call, check);
  for (const action of [call, fold, { type: "raise", to: 10 }] as const) {
    reject(flop, { type: "move", seat: 1, action }, "illegal_bet");
  }
});

test("Italian deal, stand pat, exchange five, final betting starts at aggressor", () => {
  const config = { ...italian, rules: { ...italian.rules, maxDiscards: 5 } };
  const s = start(
    config,
    [100, 100],
    "7c 7s 8c 8s 9c 9s Tc Ts Jc Js Qd Kd Ad Qs Ks",
  );
  expect(s).toMatchObject({
    phase: "beforeDraw",
    turn: 1,
    price: 0,
    players: [
      { stack: 95, hand: cards("7s 8s 9s Ts Js") },
      { stack: 95, hand: cards("7c 8c 9c Tc Jc") },
    ],
  });
  const draw = play(s, check, { type: "bet", to: 15 }, call);
  expect(draw).toMatchObject({ turn: 1, phase: "draw" });
  reject(draw, { type: "move", seat: 1, action: check }, "illegal_draw");
  const final = play(
    draw,
    { type: "draw", discardIndices: [0, 1, 2, 3, 4] },
    pat,
  );
  expect(final.players[1]!.hand).toEqual(cards("Qd Kd Ad Qs Ks"));
  expect(final.players[0]!.hand).toEqual(s.players[0]!.hand);
  expect(final).toMatchObject({ phase: "afterDraw", turn: 0 });
  const end = step(play(final, check, check), { type: "settle" });
  expect(end.players.map((p) => p.stack)).toEqual([120, 80]);
});

test("all-in players draw, disconnected players stand pat, earlier discards recycle only", () => {
  const config = { ...italian, rules: italianProfile(10) };
  const s = start(config, Array(10).fill(5));
  const two = { type: "draw", discardIndices: [0, 1] } as const;
  expect(s.phase).toBe("draw");
  expect(s.stock).toHaveLength(2);
  reject(
    s,
    {
      type: "move",
      seat: 1,
      action: { type: "draw", discardIndices: [0, 1, 2] },
    },
    "illegal_draw",
  );
  const first = play(s, two);
  const second = play(first, two);
  expect(second.players[2]!.hand.slice(0, 2).map(cardId).sort()).toEqual(
    first.discards.map(cardId).sort(),
  );
  expect(new Set(second.players.flatMap((p) => p.hand.map(cardId))).size).toBe(
    50,
  );
  const offline = step(second, {
    type: "presence",
    seat: 3,
    presence: "disconnected",
  });
  expect(offline.turn).toBe(4);
  expect(play(offline, pat, pat, pat, pat, pat, pat, pat).phase).toBe(
    "showdown",
  );
  const capped = start(
    { ...config, rules: { ...config.rules, drawPolicy: "capToStock" } },
    Array(10).fill(5),
  );
  reject(
    play(capped, two),
    { type: "move", seat: 2, action: two },
    "illegal_draw",
  );
  reject(
    capped,
    {
      type: "move",
      seat: 1,
      action: { type: "draw", discardIndices: [0, 1, 2, 3, 4] },
    },
    "illegal_draw",
  );
});

test("invalid or unconfigured packs cannot be dealt", () => {
  const seats = [
    { seat: 0, stack: 100 },
    { seat: 1, stack: 100 },
  ];
  const unconfigured = createState({ ...italian, rules: null }, seats);
  reject(unconfigured, { type: "start", deal: deal(italian) }, "invalid_deal");
  const table = createState(italian, seats);
  reject(table, { type: "start", deal: deal(holdem) }, "invalid_deal");
  const prepared = deal(italian);
  reject(
    table,
    { type: "start", deal: { ...prepared, cards: prepared.cards.slice(1) } },
    "invalid_deal",
  );
  reject(
    table,
    {
      type: "start",
      deal: {
        ...prepared,
        cards: [...cards("2c"), ...prepared.cards.slice(1)],
      },
    },
    "invalid_deal",
  );
  reject(
    table,
    { type: "start", deal: { ...prepared, cards: cards("7c 7c") } },
    "invalid_action",
  );
  const tooMany = createState(
    italian,
    Array.from({ length: 7 }, (_, seat) => ({ seat, stack: 10 })),
  );
  reject(tooMany, { type: "start", deal: prepared }, "invalid_deal");
});

test("random all-in stacks conserve chips for 2–10 players including short antes", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 1, max: 200 }), {
        minLength: 2,
        maxLength: 10,
      }),
      (stacks) => {
        let s = start({ ...holdem, ante: 3 }, stacks);
        for (let i = 0; i < 50 && s.turn !== null; i++) {
          const p = s.players[s.turn]!;
          const canRaise =
            s.players.some((other) => other !== p && other.stack > 0) &&
            (p.actedAt === null || s.price - p.actedAt >= s.minRaise);
          s = play(s, canRaise ? all : call);
        }
        const end = step(s, { type: "settle" });
        expect(end.players.reduce((n, p) => n + p.stack, 0)).toBe(
          stacks.reduce((n, a) => n + a, 0),
        );
      },
    ),
  );
});
