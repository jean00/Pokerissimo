import { expect, test, vi } from "vitest";
import { deck, lobbyConfig, type Card } from "@poker/engine";
import { TableSession } from "@poker/protocol";
import { discards, strategies } from "../src/adapters/bots.ts";
import { LocalCpuClient } from "../src/adapters/local.ts";

test("suspended local CPU resumes through the timeout policy and cancels on close", () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  const policy = vi.fn(strategies.caller);
  const client = new LocalCpuClient([policy]);
  const update = vi.fn();
  const error = vi.fn();
  try {
    client.connect(lobbyConfig("cpu", "holdem", 2), { update, error });
    client.send({ type: "settings", smallBlind: 5, bigBlind: 10, seconds: 30 });
    client.send({ type: "start" });
    client.send({ type: "action", action: { type: "call" } });
    vi.setSystemTime(Date.now() + 31_000);
    vi.advanceTimersByTime(500);
    expect(update.mock.lastCall?.[0].snapshot.phase).toBe("flop");
    expect(policy).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    client.close();
    vi.runAllTimers();
    expect(policy).not.toHaveBeenCalled();
  } finally {
    client.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test("draw estimator protects matches, made straights and suit draws within stock", () => {
  const room = new TableSession(lobbyConfig("cpu", "italiana", 2), {
    uint32: () => 0,
  });
  const a = room.join();
  const b = room.join();
  room.command(a, { type: "start", deck: "full" });
  room.command(b, { type: "action", action: { type: "check" } });
  room.command(a, { type: "action", action: { type: "check" } });
  const view = room.view(b);
  const pack = deck();
  /** Test only with the projected private hand replaced. */
  function estimate(hand: Card[], drawLimit = 4) {
    return discards({
      ...view,
      drawLimit,
      snapshot: { ...view.snapshot, ownCards: hand },
    });
  }
  expect(
    estimate([pack[0]!, pack[5]!, pack[10]!, pack[15]!, pack[16]!]),
  ).toEqual([]);
  expect(
    estimate([pack[0]!, pack[8]!, pack[20]!, pack[28]!, pack[37]!]),
  ).toEqual([4]);
  expect(
    estimate([pack[0]!, pack[1]!, pack[14]!, pack[27]!, pack[38]!], 2),
  ).toEqual([2, 3]);
});

test("strategy choices respond to pot odds and premium pairs", () => {
  const room = new TableSession(lobbyConfig("cpu", "holdem", 2), {
    uint32: () => 0,
  });
  const a = room.join();
  room.join();
  room.command(a, { type: "start" });
  const view = room.view(a);
  const premium = {
    ...view,
    snapshot: { ...view.snapshot, ownCards: deck().slice(-2) },
  };
  expect(strategies.aggressive(premium).type).toBe("raise");
  expect(strategies.caller(premium).type).toBe("call");
  expect(
    strategies["tight-passive"]({ ...premium, price: 900, canRaise: false })
      .type,
  ).toBe("fold");
  expect(strategies["tight-passive"](premium).type).toBe("call");
});

test.each(["holdem", "italiana"] as const)(
  "all bot styles complete ten-seat %s using only legal actions",
  (variant) => {
    const room = new TableSession(lobbyConfig("cpu", variant, 10), {
      uint32: () => 0,
    });
    const players = Array.from({ length: 10 }, () => room.join());
    expect(
      room.command(players[0]!, { type: "start", deck: "stripped" }),
    ).toBeUndefined();
    const styles = Object.values(strategies);
    for (let i = 0; i < 150; i++) {
      const turn = room.view(players[0]!).snapshot.actingSeat;
      if (turn === null) break;
      const player = players[turn]!;
      const view = room.view(player);
      const action = styles[turn % styles.length]!(view);
      expect(room.command(player, { type: "action", action })).toBeUndefined();
    }
    expect(["showdown", "complete"]).toContain(
      room.view(players[0]!).snapshot.phase,
    );
  },
);
