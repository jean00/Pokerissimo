import { z } from "zod";
import { Category, Rank, Suit, unique } from "./cards.ts";

export const GameMode = z.enum(["multiplayer", "cpu"]);
export type GameMode = z.infer<typeof GameMode>;
export const Chips = z.int().nonnegative();
export const Capacity = z.int().min(2).max(10);
export const ItalianRules = z
  .strictObject({
    lowestRank: Rank.refine((rank) => rank <= 9, "Need at least six ranks"),
    minimumBeatsMaximum: z.boolean().optional(),
    strongestFirst: z
      .array(Category)
      .length(Category.options.length)
      .refine(unique)
      .readonly(),
    suitOrder: z.array(Suit).length(4).refine(unique).readonly().nullable(),
    maxDiscards: z.int().min(0).max(5),
    drawPolicy: z.enum(["capToStock", "recyclePriorDiscardsThenCap"]),
  })
  .readonly();
export type ItalianRules = z.infer<typeof ItalianRules>;

const shared = {
  mode: GameMode,
  maxPlayers: Capacity,
  startingStack: Chips.positive(),
};
export const TableConfig = z
  .discriminatedUnion("variant", [
    z
      .strictObject({
        ...shared,
        variant: z.literal("holdem"),
        betting: z.literal("noLimit"),
        smallBlind: Chips.positive(),
        bigBlind: Chips.positive(),
        ante: Chips.optional(),
      })
      .refine(
        (c) => c.smallBlind < c.bigBlind,
        "Small blind must be below big blind",
      ),
    z.strictObject({
      ...shared,
      variant: z.literal("italiana"),
      ante: Chips.positive(),
      rules: ItalianRules.nullable(),
    }),
  ])
  .readonly();
export type TableConfig = z.infer<typeof TableConfig>;

/** Supplies lobby stakes only; Italian house rules require an explicit selection. */
export function lobbyConfig(
  mode: GameMode,
  variant: TableConfig["variant"],
  maxPlayers: number,
): TableConfig {
  const base = { mode, variant, maxPlayers, startingStack: 1000 };
  return TableConfig.parse(
    variant === "holdem"
      ? { ...base, betting: "noLimit", smallBlind: 5, bigBlind: 10 }
      : { ...base, ante: 5, rules: null },
  );
}
