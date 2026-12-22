import { afterEach, expect, test, vi } from "vitest";
import { lobbyConfig } from "@poker/engine";
import { TableSession } from "../src/index.ts";

const rng = { uint32: () => 0 };
const settings = {
  type: "settings",
  smallBlind: 10,
  bigBlind: 20,
  seconds: 5,
} as const;
afterEach(() => {
  vi.useRealTimers();
});

test("absolute timeout checks for free, folds facing a bet, and never reveals a fold win", () => {
  vi.useFakeTimers();
  const room = new TableSession(lobbyConfig("multiplayer", "holdem", 2), rng);
  const a = room.join();
  const b = room.join();
  expect(room.command(b, settings)).toBe("not_host");
  expect(room.command(a, { ...settings, bigBlind: 5 })).toBe(
    "invalid_settings",
  );
  expect(room.command(a, settings)).toBeUndefined();
  room.command(a, { type: "start" });
  expect(room.command(a, settings)).toBe("wrong_phase");
  expect(room.view(a).price).toBe(20);
  room.command(a, { type: "action", action: { type: "call" } });
  const deadline = room.deadline;
  vi.advanceTimersByTime(4999);
  room.connected(b, false);
  room.expire();
  expect(room.deadline).toBe(deadline);
  expect(room.view(a).snapshot.phase).toBe("preflop");
  vi.advanceTimersByTime(1);
  room.expire();
  expect(room.view(a).snapshot.phase).toBe("flop");
  room.connected(b, true);
  expect(
    room.command(b, { type: "action", action: { type: "bet", to: 20 } }),
  ).toBeUndefined();
  vi.advanceTimersByTime(5000);
  expect(room.command(a, { type: "action", action: { type: "call" } })).toBe(
    "stale_revision",
  );
  room.expire();
  expect(room.view(b).snapshot).toMatchObject({
    phase: "complete",
    revealed: [],
  });
  expect(room.view(a).awards).toEqual([{ amount: 40, winners: [1] }]);
  expect(room.view(a).winnerSeat).toBeNull();
  vi.advanceTimersByTime(4000);
  room.expire();
  const next = room.view(a).snapshot;
  expect(next).toMatchObject({ phase: "preflop", dealerSeat: 1 });
  expect(next.seats.map((p) => p.stack + p.committed)).toEqual([980, 1020]);
});

test.each([
  ["cpu", 0, 0],
  ["cpu", 5, 1],
  ["multiplayer", 0, 0],
  ["multiplayer", 4, null],
] as const)(
  "%s: final winner after settlement with deterministic draw %i",
  (mode, word, winner) => {
    vi.useFakeTimers();
    const room = new TableSession(lobbyConfig(mode, "holdem", 2), {
      uint32: () => word,
    });
    const a = room.join();
    const b = room.join();
    room.command(a, { type: "start" });
    room.command(a, { type: "action", action: { type: "allIn" } });
    room.command(b, { type: "action", action: { type: "call" } });
    expect(room.view(a).winnerSeat).toBeNull();
    vi.advanceTimersByTime(3000);
    room.expire();
    if (mode === "cpu" && winner === 0) {
      expect(room.view(a).winnerSeat).toBe(0);
      expect(room.view(b).snapshot.seats[1]?.stack).toBe(0);
      expect(room.deadline).toBeNull();
      return;
    }
    expect(room.view(a).winnerSeat).toBeNull();
    expect(room.command(a, { type: "start" })).toBe("wrong_phase");
    if (winner === null) {
      expect(room.view(a).awards[0]?.winners).toHaveLength(2);
    } else {
      expect(room.view(b).pendingRebuys).toEqual([1 - winner]);
      expect(
        room.command(winner === 0 ? b : a, { type: "rebuy" }),
      ).toBeUndefined();
    }
    vi.advanceTimersByTime(4000);
    room.expire();
    expect(room.view(a).snapshot.phase).toBe("preflop");
    expect(
      room.view(a).snapshot.seats.map((p) => p.stack + p.committed),
    ).toEqual(
      winner === 0 ? [2000, 1000] : winner === 1 ? [1000, 2000] : [1000, 1000],
    );
  },
);

/** A bust is not final until the player declines or the rebuy window expires. */
test.each(["leave", "timeout"])("multiplayer victory after %s", (choice) => {
  vi.useFakeTimers();
  const room = new TableSession(lobbyConfig("multiplayer", "holdem", 2), rng);
  const a = room.join();
  const b = room.join();
  room.command(a, { type: "start" });
  room.command(a, { type: "action", action: { type: "allIn" } });
  room.command(b, { type: "action", action: { type: "call" } });
  vi.advanceTimersByTime(3000);
  room.expire();
  vi.advanceTimersByTime(29999);
  room.expire();
  expect(room.view(a).winnerSeat).toBeNull();
  if (choice === "leave") room.command(b, { type: "leaveSeat" });
  else {
    vi.advanceTimersByTime(1);
    room.expire();
  }
  expect(b.seat).toBeNull();
  expect(room.view(a).winnerSeat).toBe(0);
  expect(room.view(b).winnerSeat).toBe(0);
  expect(room.deadline).toBeNull();
});

test("only live hands are revealed, for the showdown window alone", () => {
  vi.useFakeTimers();
  const room = new TableSession(lobbyConfig("multiplayer", "holdem", 3), rng);
  const a = room.join();
  const b = room.join();
  const c = room.join();
  const spectator = room.join();
  expect(room.command(spectator, { type: "takeSeat" })).toBe("table_full");
  room.command(a, { type: "start" });
  room.command(a, { type: "action", action: { type: "fold" } });
  room.command(b, { type: "action", action: { type: "allIn" } });
  expect(room.view(spectator).snapshot).toMatchObject({
    ownCards: [],
    revealed: [],
  });
  room.command(c, { type: "action", action: { type: "call" } });
  expect(room.view(spectator).snapshot).toMatchObject({
    phase: "showdown",
    ownCards: [],
    revealed: [{ seat: 1 }, { seat: 2 }],
  });
  vi.advanceTimersByTime(3000);
  room.expire();
  expect(room.view(spectator).snapshot).toMatchObject({
    phase: "complete",
    revealed: [],
  });
  expect(room.view(spectator).winnerSeat).toBeNull();
  vi.advanceTimersByTime(30000);
  room.expire();
  vi.advanceTimersByTime(4000);
  room.expire();
  expect(room.view(a).snapshot.phase).toBe("preflop");
});

test("ten-seat Italian draw caps the stock, stands pat on timeout, and gates guests", () => {
  vi.useFakeTimers();
  const room = new TableSession(
    lobbyConfig("multiplayer", "italiana", 10),
    rng,
  );
  const players = Array.from({ length: 10 }, () => room.join());
  const spectator = room.join();
  expect(spectator.seat).toBeNull();
  expect(room.command(players[0]!, { type: "start" })).toBe("invalid_settings");
  room.command(players[0]!, { type: "start", deck: "stripped" });
  for (const player of [...players.slice(1), players[0]!]) {
    expect(
      room.command(player, { type: "action", action: { type: "check" } }),
    ).toBeUndefined();
  }
  const current = room.view(players[1]!);
  expect(current.drawLimit).toBe(2);
  expect(current.snapshot.ownCards).toHaveLength(5);
  expect(
    room.command(players[1]!, {
      type: "action",
      action: { type: "draw", discardIndices: [0, 1, 2] },
    }),
  ).toBe("illegal_draw");
  vi.advanceTimersByTime(30000);
  room.expire();
  expect(room.view(players[1]!).snapshot.ownCards).toEqual(
    current.snapshot.ownCards,
  );
  expect(room.view(spectator).snapshot).toMatchObject({
    actingSeat: 2,
    ownCards: [],
    revealed: [],
  });
});
