import { z } from "zod";

export const Suit = z.enum(["clubs", "diamonds", "hearts", "spades"]);
export const Rank = z.literal([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
export const Card = z.strictObject({ rank: Rank, suit: Suit }).readonly();
export type Card = z.infer<typeof Card>;

export const Category = z.enum([
  "highCard",
  "pair",
  "twoPair",
  "trips",
  "straight",
  "flush",
  "fullHouse",
  "quads",
  "straightFlush",
]);
export const HandRank = z
  .strictObject({
    category: Category,
    tieBreak: z.array(z.int().nonnegative()).readonly(),
  })
  .readonly();
export type HandRank = z.infer<typeof HandRank>;

/** Checks uniqueness without imposing an ordering on the values. */
export function unique(values: readonly unknown[]) {
  return new Set(values).size === values.length;
}
