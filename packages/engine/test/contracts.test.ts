import { expect, test } from "vitest";
import * as fc from "fast-check";
import {
  Action,
  TableConfig,
  TableSnapshot,
  italianProfile,
  lobbyConfig,
  waitingSeat,
  waitingSnapshot,
} from "../src/index.ts";
import { cards } from "./fixtures.ts";

test("capacity and occupied indices agree for both variants", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -2, max: 15 }),
      fc.constantFrom("holdem" as const, "italiana" as const),
      (size, variant) => {
        const config = { ...lobbyConfig("cpu", variant, 2), maxPlayers: size };
        expect(TableConfig.safeParse(config).success).toBe(
          size >= 2 && size <= 10,
        );
        if (size < 2 || size > 10) return;
        const seat = waitingSeat(config, size - 1, "cpu");
        const snapshot = waitingSnapshot("demo", config, [seat], seat.seat, 0);
        expect(
          TableSnapshot.safeParse({ ...snapshot, seats: [seat, seat] }).success,
        ).toBe(false);
        expect(
          TableSnapshot.safeParse({ ...snapshot, actingSeat: 0 }).success,
        ).toBe(false);
      },
    ),
  );
});

test("unconfigured Italian rules cannot start play", () => {
  const config = lobbyConfig("cpu", "italiana", 4);
  const table = waitingSnapshot(
    "demo",
    config,
    [waitingSeat(config, 0, "human")],
    0,
    0,
  );
  expect(
    TableSnapshot.safeParse({ ...table, phase: "beforeDraw" }).success,
  ).toBe(false);
});

test("draw allows standing pat but not duplicates or non-existent cards", () => {
  for (const [discardIndices, valid] of [
    [[], true],
    [[0, 4], true],
    [[1, 1], false],
    [[5], false],
  ] as const) {
    expect(Action.safeParse({ type: "draw", discardIndices }).success).toBe(
      valid,
    );
  }
});

test("snapshot enforces public card limits, pot references and variant streets", () => {
  const config = lobbyConfig("multiplayer", "holdem", 4);
  const seat = waitingSeat(config, 0, "human");
  const base = waitingSnapshot("a", config, [seat], 0, 1);
  const flop = {
    ...base,
    phase: "flop",
    board: cards("2c 3s 4d"),
    seats: [{ ...seat, status: "active", cardCount: 2 }],
    ownCards: cards("Ah Qd"),
    pots: [{ amount: 10, eligibleSeats: [0] }],
  };
  const revealed = [{ seat: 0, cards: flop.ownCards }];
  expect(TableSnapshot.safeParse(flop).success).toBe(true);
  expect(
    TableSnapshot.safeParse({ ...flop, phase: "complete", revealed }).success,
  ).toBe(true);
  const italian = {
    ...lobbyConfig("cpu", "italiana", 4),
    rules: italianProfile(4),
  };
  expect(
    TableSnapshot.safeParse({
      ...base,
      config: italian,
      phase: "draw",
      seats: flop.seats,
    }).success,
  ).toBe(true);
  for (const changes of [
    { viewerSeat: null },
    { phase: "draw" },
    { phase: "turn" },
    { revealed },
    { revealed: [{ seat: 0, cards: flop.board }] },
    { config: italian },
    { pots: [{ amount: 5, eligibleSeats: [3] }] },
    { seats: [{ ...seat, cardCount: 3 }] },
  ]) {
    expect(TableSnapshot.safeParse({ ...flop, ...changes }).success).toBe(
      false,
    );
  }
});
