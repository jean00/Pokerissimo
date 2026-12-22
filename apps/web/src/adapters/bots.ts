import {
  Category,
  evaluateHoldem,
  evaluateItalian,
  type Action,
  type Card,
} from "@poker/engine";
import type { View } from "@poker/protocol";

export type BotStrategy = (view: View) => Action;

/** Preserve made hands, matches, four-flushes and four-card straight draws. */
export function discards(view: View): number[] {
  const { ownCards: hand, config } = view.snapshot;
  if (config.variant !== "italiana" || !config.rules)
    throw new Error("Expected Italian draw");
  const rules = config.rules;
  const { category } = evaluateItalian(hand, rules);
  if (!["highCard", "pair", "twoPair", "trips", "quads"].includes(category))
    return [];
  const indices = hand.map((_, i) => i);
  const matched = indices.filter((i) =>
    hand.some((c, j) => i !== j && c.rank === hand[i]!.rank),
  );
  let keep = matched;
  if (matched.length < 3) {
    for (const { suit } of hand) {
      const suited = indices.filter((i) => hand[i]!.suit === suit);
      if (suited.length === 4) keep = suited;
    }
    for (let low = rules.lowestRank - 1; low <= 10 && keep.length < 4; low++) {
      const run = new Map<number, number>();
      for (const i of indices) {
        const rank = hand[i]!.rank;
        if (
          (rank >= low && rank < low + 5) ||
          (rank === 14 && low < rules.lowestRank)
        )
          run.set(rank, i);
      }
      if (run.size === 4) keep = [...run.values()];
    }
  }
  if (!keep.length) keep = indices.filter((i) => hand[i]!.rank >= 12);
  return indices
    .filter((i) => !keep.includes(i))
    .sort((a, b) => hand[a]!.rank - hand[b]!.rank)
    .slice(0, view.drawLimit);
}

/** Rough made-hand and draw value, not a claim of exact showdown equity. */
function strength(view: View) {
  const { ownCards, board, config } = view.snapshot;
  if (config.variant === "italiana" && config.rules) {
    const rank = evaluateItalian(ownCards, config.rules);
    return (
      0.2 + (8 - config.rules.strongestFirst.indexOf(rank.category)) * 0.095
    );
  }
  const cards = [...ownCards, ...board];
  if (cards.length === 7)
    return (
      0.16 + Category.options.indexOf(evaluateHoldem(cards).category) * 0.1
    );
  const high = Math.max(...ownCards.map((c) => c.rank));
  const matches = cards.length - new Set(cards.map((c) => c.rank)).size;
  const suited = cards.some(
    (card: Card) => cards.filter((c) => c.suit === card.suit).length >= 4,
  );
  return Math.min(0.95, high / 40 + matches * 0.23 + (suited ? 0.14 : 0));
}

/** Compare the price to the pot and use legal street-total targets. */
function strategy(
  style: "tight-passive" | "aggressive" | "caller",
): BotStrategy {
  return (view) => {
    const { snapshot, price, minRaise, canRaise } = view;
    if (snapshot.phase === "draw")
      return { type: "draw", discardIndices: discards(view) };
    const self = snapshot.seats.find((p) => p.seat === snapshot.viewerSeat)!;
    const due = Math.min(self.stack, price - self.streetBet);
    const pot = snapshot.pots.reduce((n, p) => n + p.amount, 0);
    const odds = due / Math.max(1, pot + due);
    const value = strength(view);
    if (
      canRaise &&
      style !== "caller" &&
      value > (style === "aggressive" ? 0.34 : 0.8)
    ) {
      const to = price + Math.max(minRaise, Math.ceil(pot / 2));
      return to >= self.stack + self.streetBet
        ? { type: "allIn" }
        : { type: price ? "raise" : "bet", to };
    }
    if (!due) return { type: "check" };
    return {
      type:
        style !== "caller" &&
        value < odds + (style === "tight-passive" ? 0.12 : 0)
          ? "fold"
          : "call",
    };
  };
}

export const strategies = {
  "tight-passive": strategy("tight-passive"),
  aggressive: strategy("aggressive"),
  caller: strategy("caller"),
};
