import { z } from "zod";
import { Action, Capacity, Chips, Id, TableSnapshot } from "@poker/engine";

const v = z.literal(1);
const token = z.uuid();
const sequence = z.int().nonnegative();
const seat = z.int().min(0).max(9);
const turnSeconds = z.union([z.literal(0), z.int().min(5).max(120)]);
export const Command = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("start"),
    deck: z.enum(["full", "stripped"]).optional(),
  }),
  z.strictObject({ type: z.literal("action"), action: Action }),
  z.strictObject({
    type: z.literal("settings"),
    seconds: turnSeconds,
    smallBlind: Chips.positive().max(999),
    bigBlind: Chips.positive().max(1000),
  }),
  z.strictObject({ type: z.literal("takeSeat") }),
  z.strictObject({ type: z.literal("leaveSeat") }),
  z.strictObject({ type: z.literal("away"), away: z.boolean() }),
  z.strictObject({ type: z.literal("rebuy") }),
]);
export type Command = z.infer<typeof Command>;
export const Request = z.strictObject({
  v,
  type: z.literal("command"),
  tableId: Id,
  seq: sequence.positive(),
  expectedRevision: sequence,
  command: Command,
});
export type Request = z.infer<typeof Request>;
export const ClientMessage = z.discriminatedUnion("type", [
  z.strictObject({
    v,
    type: z.literal("join"),
    variant: z.enum(["holdem", "italiana"]),
    maxPlayers: Capacity,
    token: token.optional(),
  }),
  z.strictObject({ v, type: z.literal("leave") }),
  Request,
]);
export type ClientMessage = z.infer<typeof ClientMessage>;
export const ErrorCode = z.enum([
  "invalid_message",
  "already_joined",
  "table_full",
  "not_seated",
  "not_host",
  "stale_revision",
  "invalid_sequence",
  "session_expired",
  "invalid_settings",
  "already_seated",
  "invalid_action",
  "unknown_seat",
  "wrong_phase",
  "not_your_turn",
  "not_enough_players",
  "invalid_deal",
  "illegal_bet",
  "illegal_draw",
  "chip_overflow",
]);
export type ErrorCode = z.infer<typeof ErrorCode>;
export const View = z.strictObject({
  snapshot: TableSnapshot,
  host: seat.nullable(),
  seconds: turnSeconds,
  deadline: sequence.nullable(),
  winnerSeat: seat.nullable(),
  pendingRebuys: z.array(seat).max(10),
  price: Chips,
  minRaise: Chips,
  canRaise: z.boolean(),
  drawLimit: z.int().min(0).max(5),
  awards: z.array(z.strictObject({ amount: Chips, winners: z.array(seat) })),
});
export type View = z.infer<typeof View>;
export const Receipt = z.strictObject({
  v,
  type: z.literal("receipt"),
  seq: sequence,
  error: ErrorCode.optional(),
});
export type Receipt = z.infer<typeof Receipt>;
export const ServerMessage = z.discriminatedUnion("type", [
  z.strictObject({ v, type: z.literal("welcome"), token, lastSeq: sequence }),
  z.strictObject({ v, type: z.literal("snapshot"), view: View }),
  Receipt,
  z.strictObject({ v, type: z.literal("error"), code: ErrorCode }),
]);
export type ServerMessage = z.infer<typeof ServerMessage>;

/** Treat malformed JSON and invalid shapes as protocol errors, not transport failures. */
export function decode<T>(schema: z.ZodType<T>, text: string): T | null {
  let input: unknown;
  try {
    input = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const result = schema.safeParse(input);
  return result.success ? result.data : null;
}
