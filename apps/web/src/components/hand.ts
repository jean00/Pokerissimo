import {
  Category,
  compareHands,
  evaluateHoldem,
  evaluateItalian,
  italianProfile,
  type Card,
  type HandRank,
  type TableSnapshot,
} from "@poker/engine";

export const hands: Record<HandRank["category"], [string, string]> = {
  straightFlush: ["Scala reale", "A♠ K♠ Q♠ J♠ 10♠"],
  quads: ["Poker", "K♠ K♥ K♦ K♣ 9♠"],
  flush: ["Colore", "A♦ J♦ 9♦ 8♦ 7♦"],
  fullHouse: ["Full", "Q♠ Q♥ Q♦ 7♣ 7♠"],
  straight: ["Scala", "10♠ J♥ Q♦ K♣ A♠"],
  trips: ["Tris", "J♣ J♦ J♥ 9♠ 8♣"],
  twoPair: ["Doppia coppia", "10♣ 10♦ 8♠ 8♥ A♦"],
  pair: ["Coppia", "A♣ A♥ 9♠ 8♣ 7♦"],
  highCard: ["Carta alta", "A♣ J♠ 9♦ 8♥ 7♣"],
};

// Use the configurable five-card evaluator before seven cards are available.
const standardFive = {
  ...italianProfile(2, true),
  strongestFirst: [...Category.options].reverse(),
  minimumBeatsMaximum: false,
  suitOrder: null,
};

/** Compare only made hands; never fill in unknown community cards. */
function holdemRank(cards: readonly Card[]): HandRank {
  const [a, b] = cards;
  if (cards.length === 2 && a && b) {
    return {
      category: a.rank === b.rank ? "pair" : "highCard",
      tieBreak: [Math.max(a.rank, b.rank)],
    };
  }
  if (cards.length === 5) return evaluateItalian(cards, standardFive);
  if (cards.length === 6) {
    return cards
      .map((_, i) =>
        evaluateItalian(
          cards.filter((_, j) => i !== j),
          standardFive,
        ),
      )
      .reduce((best, next) => (compareHands(next, best) > 0 ? next : best));
  }
  return evaluateHoldem(cards);
}

/** Describe the viewer's best combination, excluding kickers and suit tie-breaks. */
export function handLabel({
  ownCards,
  board,
  config,
}: Pick<TableSnapshot, "ownCards" | "board" | "config">) {
  if (!ownCards.length) return null;
  const rules = config.variant === "italiana" ? config.rules : null;
  if (config.variant === "italiana" && !rules) return null;
  const { category, tieBreak } = rules
    ? evaluateItalian(ownCards, rules)
    : holdemRank([...ownCards, ...board]);
  const [high, second] = tieBreak.map(
    (rank) => ["J", "Q", "K", "A"][rank - 11] ?? String(rank),
  );
  const name = hands[category][0];
  switch (category) {
    case "twoPair":
      return `${name} ${high} e ${second}`;
    case "fullHouse":
      return `${name} di ${high} con ${second}`;
    case "straightFlush":
      if (high === "A") return rules ? "Scala reale massima" : "Scala reale";
      if (rules && tieBreak[0] === rules.lowestRank + 3)
        return "Scala reale minima";
      return rules ? `Scala reale al ${high}` : `Scala colore al ${high}`;
    case "straight":
      return high === "A" ? "Scala all’asso" : `Scala al ${high}`;
    default:
      return `${name} ${high}`;
  }
}
