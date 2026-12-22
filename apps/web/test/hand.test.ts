import { expect, test } from "vitest";
import { deck, italianProfile, lobbyConfig } from "@poker/engine";
import { handLabel } from "../src/components/hand.ts";

const config = lobbyConfig("cpu", "holdem", 4);
const pack = deck();
/** Pick physical cards by rank and suit from the standard pack. */
function cards(text: string) {
  return text.split(" ").map((code) => {
    const card = pack.find(
      (c) =>
        "23456789TJQKA"[c.rank - 2] === code[0] && c.suit.startsWith(code[1]!),
    );
    if (!card) throw new Error(`Invalid test card: ${code}`);
    return card;
  });
}

test("the banner follows the best made hand on each street", () => {
  const ownCards = cards("Jh Jd");
  const board = cards("Kc Ks 8h Js Kd");
  const labels = [0, 3, 4, 5].map((n) =>
    handLabel({ config, ownCards, board: board.slice(0, n) }),
  );
  expect(labels).toEqual([
    "Coppia J",
    "Doppia coppia K e J",
    "Full di J con K",
    "Full di K con J",
  ]);
  expect(handLabel({ config, ownCards: [], board })).toBeNull();
});

test.each([
  ["Ah 4d", "2s 3h 5d", "Scala al 5"],
  ["Ad 9d", "2d 3d 8d Qc", "Colore A"],
  ["Js 2s", "Jh Jd 8c", "Tris J"],
  ["Js 2s", "Jh Jd 8c Jc", "Poker J"],
  ["Js 2s", "Ah Kh Qh Jh Th", "Scala reale"],
] as const)("Hold’em %s / %s", (pocket, board, label) => {
  expect(
    handLabel({ config, ownCards: cards(pocket), board: cards(board) }),
  ).toBe(label);
});

test("Italian draw uses the stripped deck and never displays suit tie-break values", () => {
  const config = {
    mode: "cpu",
    variant: "italiana",
    ante: 5,
    startingStack: 1000,
    maxPlayers: 4,
    rules: italianProfile(4),
  } as const;
  expect(
    handLabel({ config, ownCards: cards("As 7s 8s 9s Jh"), board: [] }),
  ).toBe("Carta alta A");
  expect(
    handLabel({ config, ownCards: cards("As 7s 8s 9s Ts"), board: [] }),
  ).toBe("Scala reale minima");
});
