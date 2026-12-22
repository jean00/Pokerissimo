import { Card, cardId, prepareDeal, type TableConfig } from "../src/index.ts";

/** Compact rank/suit notation for deterministic test deals. */
export function cards(text: string): Card[] {
  return text.split(" ").map((token) =>
    Card.parse({
      rank: "23456789TJQKA".indexOf(token[0]!) + 2,
      suit: { c: "clubs", d: "diamonds", h: "hearts", s: "spades" }[token[1]!],
    }),
  );
}

/** Put a known deal first without duplicating physical cards. */
export function deal(config: TableConfig, prefix?: string) {
  const prepared = prepareDeal(config, { uint32: () => 0 });
  const first = prefix ? cards(prefix) : [];
  const ids = new Set(first.map(cardId));
  return {
    ...prepared,
    cards: [...first, ...prepared.cards.filter((c) => !ids.has(cardId(c)))],
  };
}
