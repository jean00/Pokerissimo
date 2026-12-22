import { Card, Category, type HandRank, unique } from "./cards.ts";
import { cardId } from "./deck.ts";
import { ItalianRules } from "./rules.ts";

/** Reject impossible hands before evaluating any subsets. */
function validate(cards: readonly Card[], count: number, lowest: number) {
  if (
    cards.length !== count ||
    !unique(cards.map(cardId)) ||
    !cards.every((c) => Card.safeParse(c).success && c.rank >= lowest)
  ) {
    throw new RangeError("Invalid hand");
  }
}

/** Group by multiplicity first, then by rank, to produce exact kicker vectors. */
function five(cards: readonly Card[], rules?: ItalianRules): HandRank {
  const counts = new Map<number, number>();
  for (const c of cards) counts.set(c.rank, (counts.get(c.rank) ?? 0) + 1);
  const groups = [...counts.keys()].sort(
    (a, b) => counts.get(b)! - counts.get(a)! || b - a,
  );
  const high = groups[0]!;
  const low = rules?.lowestRank ?? 2;
  const flush = cards.every((c) => c.suit === cards[0]!.suit);
  const straight =
    groups.length === 5 &&
    (high - groups[4]! === 4
      ? high
      : high === 14 && groups[1] === low + 3 && groups[4] === low && groups[1]);
  let category: HandRank["category"];
  if (straight) category = flush ? "straightFlush" : "straight";
  else if (flush) category = "flush";
  else if (counts.get(high) === 4) category = "quads";
  else if (counts.get(high) === 3)
    category = groups.length === 2 ? "fullHouse" : "trips";
  else if (counts.get(high) === 2)
    category = groups.length === 3 ? "twoPair" : "pair";
  else category = "highCard";
  const tieBreak = straight ? [straight] : groups;
  const order = rules?.suitOrder;
  if (order) {
    const key = cards.filter((c) => c.rank === tieBreak[0]);
    tieBreak.push(Math.max(...key.map((c) => 4 - order.indexOf(c.suit))));
  }
  return { category, tieBreak };
}

/** Compare vectors of the same category, strongest first. */
function compareKeys(a: HandRank, b: HandRank) {
  for (let i = 0; i < a.tieBreak.length; i++) {
    const delta = a.tieBreak[i]! - b.tieBreak[i]!;
    if (delta) return delta;
  }
  return 0;
}

/** Evaluate all 21 ways of omitting two cards, including playing the board. */
export function evaluateHoldem(cards: readonly Card[]): HandRank {
  validate(cards, 7, 2);
  let best: HandRank | undefined;
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 7; j++) {
      const rank = five(cards.filter((_, k) => k !== i && k !== j));
      if (!best || compareHands(rank, best) > 0) best = rank;
    }
  }
  return best!;
}

/** Evaluate an Italian hand against the explicitly selected profile. */
export function evaluateItalian(
  cards: readonly Card[],
  rules: ItalianRules,
): HandRank {
  ItalianRules.parse(rules);
  validate(cards, 5, rules.lowestRank);
  return five(cards, rules);
}

/** Numeric category strength, independent of within-category house rules. */
function strength(rank: HandRank, rules?: ItalianRules) {
  return rules
    ? -rules.strongestFirst.indexOf(rank.category)
    : Category.options.indexOf(rank.category);
}

/** Positive means a wins. Not a sorting comparator under cyclic Italian rules. */
export function compareHands(
  a: HandRank,
  b: HandRank,
  rules?: ItalianRules,
): number {
  const delta = strength(a, rules) - strength(b, rules);
  if (delta) return delta;
  if (rules?.minimumBeatsMaximum && a.category === "straightFlush") {
    const min = rules.lowestRank + 3;
    if (a.tieBreak[0] === min && b.tieBreak[0] === 14) return 1;
    if (b.tieBreak[0] === min && a.tieBreak[0] === 14) return -1;
  }
  return compareKeys(a, b);
}

/** Resolve a pot as a set, keeping all tied winners in clockwise order. */
export function winnerIndices(
  ranks: readonly HandRank[],
  rules?: ItalianRules,
): number[] {
  if (!ranks.length) throw new RangeError("No eligible hands");
  const top = Math.max(...ranks.map((r) => strength(r, rules)));
  const contenders = ranks
    .map((_, i) => i)
    .filter((i) => strength(ranks[i]!, rules) === top);
  if (
    rules?.minimumBeatsMaximum &&
    ranks[contenders[0]!]!.category === "straightFlush"
  ) {
    const min = rules.lowestRank + 3;
    const highs = contenders.map((i) => ranks[i]!.tieBreak[0]!);
    if (
      highs.includes(min) &&
      highs.includes(14) &&
      highs.some((n) => n > min && n < 14)
    ) {
      const medium = Math.max(...highs.filter((n) => n < 14));
      return contenders.filter((i) => {
        const rank = ranks[i]!;
        return (
          [min, medium, 14].includes(rank.tieBreak[0]!) &&
          !contenders.some(
            (j) =>
              ranks[j]!.tieBreak[0] === rank.tieBreak[0] &&
              compareKeys(ranks[j]!, rank) > 0,
          )
        );
      });
    }
  }
  let best = contenders[0]!;
  for (const i of contenders)
    if (compareHands(ranks[i]!, ranks[best]!, rules) > 0) best = i;
  return contenders.filter((i) => compareKeys(ranks[i]!, ranks[best]!) === 0);
}
