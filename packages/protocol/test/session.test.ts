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
  expect(room.command(b, { type: "action", action: { type: "bet", to: 20 } })).toBeUndefined();
  vi.advanceTimersByTime(5000);
  expect(room.command(a, { type: "action", action: { type: "call" } })).toBe("stale_revision");
  room.expire();
  expect(room.view(b).snapshot).toMatchObject({ phase: "complete", revealed: [] });
  expect(room.view(a).awards).toEqual([{ amount: 40, winners: [1] }]);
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
  expect(room.view(spectator).snapshot).toMatchObject({ ownCards: [], revealed: [] });
  room.command(c, { type: "action", action: { type: "call" } });
  expect(room.view(spectator).snapshot).toMatchObject({ phase: "showdown", ownCards: [],
    revealed: [{ seat: 1 }, { seat: 2 }] });
  vi.advanceTimersByTime(3000);
  room.expire();
  expect(room.view(spectator).snapshot).toMatchObject({ phase: "complete", revealed: [] });
});

test("ten-seat Italian draw caps the stock, stands pat on timeout, and gates guests", () => {
  vi.useFakeTimers();
  const room = new TableSession(lobbyConfig("multiplayer", "italiana", 10), rng);
  const players = Array.from({ length: 10 }, () => room.join());
  const spectator = room.join();
  expect(spectator.seat).toBeNull();
  expect(room.command(players[0]!, { type: "start" })).toBe("invalid_settings");
  room.command(players[0]!, { type: "start", deck: "stripped" });
  for (const player of [...players.slice(1), players[0]!]) {
    expect(room.command(player, { type: "action", action: { type: "check" } })).toBeUndefined();
  }
  const current = room.view(players[1]!);
  expect(current.drawLimit).toBe(2);
  expect(current.snapshot.ownCards).toHaveLength(5);
  expect(room.command(players[1]!, { type: "action", action: { type: "draw", discardIndices: [0, 1, 2] } })).toBe("illegal_draw");
  vi.advanceTimersByTime(30000);
  room.expire();
  expect(room.view(players[1]!).snapshot.ownCards).toEqual(current.snapshot.ownCards);
  expect(room.view(spectator).snapshot).toMatchObject({ actingSeat: 2, ownCards: [], revealed: [] });
});
