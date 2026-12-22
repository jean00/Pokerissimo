import { z } from "zod";
import { Card, Rank, Suit, unique } from "./cards.ts";
import { Capacity, ItalianRules, type TableConfig } from "./rules.ts";

/** Inject Web Crypto in production, a deterministic word source in tests. */
export interface Rng {
  /** Sample an unsigned 32-bit word. */
  uint32(): number;
}

/** Uses the host CSPRNG directly; never falls back to Math.random. */
export function cryptoRng(source: {
  getRandomValues(array: Uint32Array<ArrayBuffer>): Uint32Array;
}): Rng {
  const word = new Uint32Array(1);
  return { uint32: () => source.getRandomValues(word)[0]! };
}

/** Explicit opt-in profile; number of players means dealt-in players, not capacity. */
export function italianProfile(
  players: number,
  fullDeck = false,
): ItalianRules {
  Capacity.parse(players);
  return ItalianRules.parse({
    lowestRank: fullDeck ? 2 : Math.max(2, 11 - players),
    strongestFirst: [
      "straightFlush",
      "quads",
      "flush",
      "fullHouse",
      "straight",
      "trips",
      "twoPair",
      "pair",
      "highCard",
    ],
    suitOrder: ["hearts", "diamonds", "clubs", "spades"],
    minimumBeatsMaximum: true,
    maxDiscards: 4,
    drawPolicy: "recyclePriorDiscardsThenCap",
  });
}

/** Identify a physical card independently of object identity. */
export function cardId(card: Card) {
  return card.rank * 4 + Suit.options.indexOf(card.suit);
}

/** Build a complete pack, lowest rank through ace inclusive. */
export function deck(lowestRank: Card["rank"] = 2): Card[] {
  return [...Rank.values]
    .filter((r) => r >= lowestRank)
    .flatMap((rank) => Suit.options.map((suit) => ({ rank, suit })));
}

/** Fisher-Yates with rejection sampling, avoiding modulo bias. */
export function shuffle<T>(input: readonly T[], rng: Rng): T[] {
  const cards = [...input];
  for (let n = cards.length; n > 1; n--) {
    const limit = 2 ** 32 - (2 ** 32 % n);
    let word: number;
    do {
      word = rng.uint32();
      if (word >>> 0 !== word) throw new RangeError("Invalid RNG word");
    } while (word >= limit);
    const i = word % n;
    [cards[i], cards[n - 1]] = [cards[n - 1]!, cards[i]!];
  }
  return cards;
}

const pack = z
  .array(Card)
  .max(52)
  .refine((cards) => unique(cards.map(cardId)))
  .readonly();
export const Deal = z
  .strictObject({ cards: pack, recycling: z.array(pack).max(10).readonly() })
  .readonly();
export type Deal = z.infer<typeof Deal>;

/** Independent priorities permit unbiased discard recycling without RNG in the reducer. */
function requirements(config: TableConfig) {
  const rules = config.variant === "italiana" ? config.rules : null;
  const lowest = rules?.lowestRank ?? 2;
  const size = (15 - lowest) * 4;
  const recycle =
    rules?.drawPolicy === "recyclePriorDiscardsThenCap" &&
    config.maxPlayers * (5 + rules.maxDiscards) > size;
  return { lowest, size, orders: recycle ? config.maxPlayers : 0 };
}

/** Prepare privately on the authority, never from a player's submitted data. */
export function prepareDeal(config: TableConfig, rng: Rng): Deal {
  const { lowest, orders } = requirements(config);
  const cards = deck(lowest);
  return {
    cards: shuffle(cards, rng),
    recycling: Array.from({ length: orders }, () => shuffle(cards, rng)),
  };
}

/** Parsed packs are already duplicate-free, so size and bounds imply completeness. */
export function matchesDeck(config: TableConfig, deal: Deal) {
  const { lowest, size, orders } = requirements(config);
  return (
    deal.recycling.length === orders &&
    [deal.cards, ...deal.recycling].every(
      (cards) =>
        cards.length === size && cards.every((card) => card.rank >= lowest),
    )
  );
}
