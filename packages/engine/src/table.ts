import { z } from "zod";
import { Card, unique } from "./cards.ts";
import { Chips, TableConfig } from "./rules.ts";

export const Id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/);
const SeatIndex = z.int().min(0).max(9);
export const PlayerSeat = z
  .strictObject({
    seat: SeatIndex,
    playerId: Id,
    name: z.string().trim().min(1).max(32),
    controller: z.enum(["human", "cpu"]),
    status: z.enum(["waiting", "active", "folded", "allIn", "away"]),
    stack: Chips,
    streetBet: Chips,
    committed: Chips,
    cardCount: z.int().min(0).max(5),
  })
  .readonly();
export type PlayerSeat = z.infer<typeof PlayerSeat>;
export const Pot = z
  .strictObject({
    amount: Chips,
    eligibleSeats: z.array(SeatIndex).min(1).max(10).refine(unique).readonly(),
  })
  .readonly();
export type Pot = z.infer<typeof Pot>;

const cards = z.array(Card).max(5).readonly();
const streets = { preflop: 0, flop: 3, turn: 4, river: 5 } as const;
export const TableSnapshot = z
  .strictObject({
    tableId: Id,
    revision: z.int().nonnegative(),
    config: TableConfig,
    phase: z.enum([
      "waiting",
      "preflop",
      "flop",
      "turn",
      "river",
      "beforeDraw",
      "draw",
      "afterDraw",
      "showdown",
      "complete",
    ]),
    seats: z.array(PlayerSeat).max(10).readonly(),
    dealerSeat: SeatIndex.nullable(),
    actingSeat: SeatIndex.nullable(),
    viewerSeat: SeatIndex.nullable(),
    board: cards,
    ownCards: cards,
    pots: z.array(Pot).max(10).readonly(),
    revealed: z
      .array(z.strictObject({ seat: SeatIndex, cards }).readonly())
      .max(10)
      .readonly(),
  })
  .refine((s) => {
    const occupied = new Set(s.seats.map((p) => p.seat));
    const refs = [
      s.viewerSeat,
      s.dealerSeat,
      s.actingSeat,
      ...s.revealed.map((r) => r.seat),
      ...s.pots.flatMap((p) => p.eligibleSeats),
    ];
    return (
      occupied.size === s.seats.length &&
      unique(s.seats.map((p) => p.playerId)) &&
      unique(s.revealed.map((r) => r.seat)) &&
      s.seats.every((p) => p.seat < s.config.maxPlayers) &&
      refs.every((i) => i === null || occupied.has(i))
    );
  }, "Invalid or duplicate seat reference")
  .refine((s) => {
    const { config, phase, board } = s;
    const limit = config.variant === "holdem" ? 2 : 5;
    if (
      s.ownCards.length > (s.viewerSeat === null ? 0 : limit) ||
      s.seats.some((p) => p.cardCount > limit) ||
      s.revealed.some((r) => r.cards.length > limit)
    )
      return false;
    if (phase === "waiting")
      return (
        !board.length &&
        !s.ownCards.length &&
        !s.revealed.length &&
        !s.pots.length &&
        s.actingSeat === null &&
        s.seats.every((p) => p.cardCount === 0)
      );
    const terminal = phase === "showdown" || phase === "complete";
    if (!terminal && s.revealed.length) return false;
    if (config.variant === "italiana") {
      return (
        config.rules !== null &&
        !board.length &&
        !(phase in streets) &&
        s.seats.filter((p) => p.cardCount > 0).length * 5 <=
          (15 - config.rules.lowestRank) * 4
      );
    }
    if (terminal) return [0, 3, 4, 5].includes(board.length);
    if (phase === "beforeDraw" || phase === "draw" || phase === "afterDraw")
      return false;
    return board.length === streets[phase];
  }, "Invalid phase or card visibility for this variant")
  .readonly();
export type TableSnapshot = z.infer<typeof TableSnapshot>;

/** Creates public seat data without access to private hands. */
export function waitingSeat(
  config: TableConfig,
  seat: number,
  controller: PlayerSeat["controller"],
): PlayerSeat {
  return PlayerSeat.parse({
    seat,
    playerId: `seat-${seat}`,
    controller,
    status: "waiting",
    name: `${controller === "cpu" ? "CPU" : "Player"} ${seat + 1}`,
    stack: config.startingStack,
    streetBet: 0,
    committed: 0,
    cardCount: 0,
  });
}

/** Projects a waiting table for one viewer; no server-only fields are copied. */
export function waitingSnapshot(
  tableId: string,
  config: TableConfig,
  seats: readonly PlayerSeat[],
  viewerSeat: number,
  revision: number,
): TableSnapshot {
  return TableSnapshot.parse({
    tableId,
    config,
    seats,
    viewerSeat,
    revision,
    phase: "waiting",
    dealerSeat: null,
    actingSeat: null,
    board: [],
    pots: [],
    ownCards: [],
    revealed: [],
  });
}
