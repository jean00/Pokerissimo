import { expect, test } from "vitest";
import * as fc from "fast-check";
import {
  compareHands,
  cryptoRng,
  deck,
  evaluateHoldem,
  evaluateItalian,
  italianProfile,
  shuffle,
  winnerIndices,
  type ItalianRules,
} from "../src/index.ts";
import { cards } from "./fixtures.ts";

const rules = italianProfile(4);
/** Rank one example using the four-player stripped deck by default. */
function rank(text: string, profile: ItalianRules = rules) {
  return evaluateItalian(cards(text), profile);
}

test("full and stripped packs, deterministic rejection sampling and invalid sources", () => {
  expect(cryptoRng(globalThis.crypto).uint32()).toBeGreaterThanOrEqual(0);
  expect(deck()).toHaveLength(52);
  expect(deck(rules.lowestRank)).toHaveLength(32);
  expect(italianProfile(10).lowestRank).toBe(2);
  expect(italianProfile(4, true).lowestRank).toBe(2);
  const words = [0xffffffff, 1, 0];
  const source = cryptoRng({ getRandomValues: (a) => a.fill(words.shift()!) });
  expect(shuffle([1, 2, 3], source)).toEqual([3, 1, 2]);
  expect(() => shuffle([1, 2], { uint32: () => -1 })).toThrow(RangeError);
  expect(() => rank("Ah 7d 8s 8s 9c")).toThrow(RangeError);
  expect(() => rank("Ah 7d 8s 6s 9c")).toThrow(RangeError);
  expect(() => evaluateHoldem(cards("Ac 2c"))).toThrow(RangeError);
  expect(() => winnerIndices([])).toThrow(RangeError);
});

test("shuffling preserves every card and seven-card evaluation ignores order", () => {
  fc.assert(
    fc.property(
      fc.array(fc.integer({ min: 0, max: 65535 }), {
        minLength: 51,
        maxLength: 51,
      }),
      (words) => {
        let i = 0;
        const pack = shuffle(deck(), { uint32: () => words[i++]! });
        expect(new Set(pack.map((c) => `${c.rank}${c.suit}`)).size).toBe(52);
        const hand = pack.slice(0, 7);
        expect(evaluateHoldem(hand)).toEqual(evaluateHoldem(hand.reverse()));
      },
    ),
  );
});

test.each([
  ["As 2h 3c 4d 5s Jd Qs", "straight", [5]],
  ["As 2s 3s 4s 5s 6d 7d", "straightFlush", [5]],
  ["2s 2d 2c 2h 7d Qs Kc", "quads", [2, 13]],
  ["As Ad Ac Kh Kd Kc 2d", "fullHouse", [14, 13]],
  ["Ah Kh Jh 7h 6h 2h Qc", "flush", [14, 13, 11, 7, 6]],
  ["Ac Ad Ah 2s 4s 8d 9d", "trips", [14, 9, 8]],
  ["Ad Ac Kh Kd Qs Qh 2c", "twoPair", [14, 13, 12]],
  ["Ad Ac Kh 2d 4s Qh 8c", "pair", [14, 13, 12, 8]],
  ["Ad 9c Kh 2d 4s Qh 8c", "highCard", [14, 13, 12, 9, 8]],
] as const)("best five of %s", (text, category, tieBreak) => {
  expect(evaluateHoldem(cards(text))).toEqual({ category, tieBreak });
});

test("last kicker decides; Hold'em never compares suits", () => {
  const a = evaluateHoldem(cards("Ah Ad Kd Qc 9d 4s 2s"));
  expect(
    compareHands(a, evaluateHoldem(cards("As Ac Kh Qs 8h 4s 2s"))),
  ).toBeGreaterThan(0);
  expect(compareHands(a, evaluateHoldem(cards("As Ac Kh Qs 9h 4s 2s")))).toBe(
    0,
  );
});

test("Italian precedence including flush over full house, and custom order", () => {
  const hands = [
    "Th Jh Qh Kh Ah",
    "Ts Th Tc Td Ah",
    "Ah Qh Th 9h 7h",
    "Ks Kc Kd 7h 7s",
    "7s 8h 9d Tc Js",
    "Qs Qh Qc 8d 7d",
    "Qs Qh Ks Kc 7d",
    "Js Jd Ah Kc 7s",
    "Ah Kd Qc 8h 7d",
  ].map((t) => rank(t));
  for (let i = 1; i < hands.length; i++)
    expect(compareHands(hands[i - 1]!, hands[i]!, rules)).toBeGreaterThan(0);
  expect(
    compareHands(hands[2]!, hands[3]!, {
      ...rules,
      strongestFirst: [...rules.strongestFirst].reverse(),
    }),
  ).toBeLessThan(0);
  expect(rank("As 7d 8h 9c Th").tieBreak).toEqual([10, 4]);
  expect(
    compareHands(rank("As 7d 8h 9c Th"), rank("Ac Td Js Qc Kh"), rules),
  ).toBeLessThan(0);
});

test.each([
  ["9h 9s 7d 7c Ks", "9c 9d 7h 7s Kh"],
  ["Jh Js Ac 8s 7d", "Jc Jd Ah 8h 7s"],
  ["Ah Qc Js 8h 7s", "Ad Qh Jd 8c 7d"],
  ["As 7c 8d 9s Th", "Ah 7d 8s 9c Tc"],
  ["Ah Qh Th 9h 7h", "Ad Qd Td 9d 7d"],
])("Italian tie suit for %s", (a, b) => {
  expect(compareHands(rank(a), rank(b), rules)).toBeGreaterThan(0);
  const neutral = { ...rules, suitOrder: null };
  expect(compareHands(rank(a, neutral), rank(b, neutral), neutral)).toBe(0);
});

test("minimum, medium and maximum form a cycle only under explicit Italian rules", () => {
  const min = rank("As 7s 8s 9s Ts");
  const middle = rank("8d 9d Td Jd Qd");
  const max = rank("Th Jh Qh Kh Ah");
  expect(winnerIndices([min, max], rules)).toEqual([0]);
  expect(winnerIndices([max, min], rules)).toEqual([1]);
  expect(winnerIndices([min, middle], rules)).toEqual([1]);
  expect(winnerIndices([middle, max], rules)).toEqual([1]);
  expect(winnerIndices([middle, min, max], rules)).toEqual([0, 1, 2]);
  expect(
    winnerIndices([max, min, middle, rank("7c 8c 9c Tc Jc")], rules),
  ).toEqual([0, 1, 2]);
  expect(
    winnerIndices([min, max], { ...rules, minimumBeatsMaximum: false }),
  ).toEqual([1]);
});
