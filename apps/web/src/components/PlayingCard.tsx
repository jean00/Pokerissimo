import { memo, useState } from "react";
import { deck, type Card } from "@poker/engine";
import { useUI } from "../store.ts";

const suits = {
  spades: ["S", "♠", "picche"],
  clubs: ["C", "♣", "fiori"],
  diamonds: ["D", "♦", "quadri"],
  hearts: ["H", "♥", "cuori"],
} as const;
const ready = new Map<string, HTMLImageElement>();

/** Deck of Cards represents tens with a single zero. */
export function cardUrl({ rank, suit }: Card) {
  return `https://deckofcardsapi.com/static/img/${"234567890JQKA"[rank - 2]}${suits[suit][0]}.png`;
}

/** Warm every face in a fixed order, independent of the user's private hand. */
export function preloadDeck() {
  let active = true;
  const faces = deck().map((card) => {
    const image = new Image();
    const url = cardUrl(card);
    image.referrerPolicy = "no-referrer";
    image.fetchPriority = "low";
    image.src = url;
    void image.decode().then(
      () => {
        if (active && image.naturalWidth) ready.set(url, image);
      },
      () => {
        ready.delete(url);
      },
    );
    return image;
  });
  return () => {
    active = false;
    ready.clear();
    for (const image of faces) image.removeAttribute("src");
  };
}

/** Speak a face without relying on a suit symbol or its color. */
export function cardName(card: Card) {
  return `${["Fante", "Donna", "Re", "Asso"][card.rank - 11] ?? card.rank} di ${suits[card.suit][2]}`;
}

/** Lock artwork at deal time; decoding a slow image must not change a visible card. */
function Face({ card, mark }: FaceProps) {
  const fourColor = useUI((s) => s.prefs.fourColor);
  const url = cardUrl(card);
  const [remote, setRemote] = useState(() => ready.has(url));
  const rank = ["J", "Q", "K", "A"][card.rank - 11] ?? card.rank;
  const suit = suits[card.suit][1];
  return (
    <span
      className={`playing-card ${card.suit}${fourColor ? " four" : ""}`}
      role="img"
      data-mark={mark}
      aria-label={
        cardName(card) +
        (mark === "main"
          ? ", combinazione vincente"
          : mark
            ? ", kicker vincente"
            : "")
      }
    >
      <svg
        viewBox="0 0 70 100"
        aria-hidden="true"
        fill="currentColor"
        fontFamily="Georgia,serif"
        fontWeight="bold"
      >
        <text x="35" y="48" textAnchor="middle" fontSize="33">
          {rank}
        </text>
        <text x="35" y="79" textAnchor="middle" fontSize="32">
          {suit}
        </text>
      </svg>
      {remote && !fourColor && (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => {
            ready.delete(url);
            setRemote(false);
          }}
        />
      )}
    </span>
  );
}

export type CardMark = "main" | "kicker" | undefined;
type FaceProps = {
  card: Card;
  faceDown?: false;
  mark?: CardMark;
};
type Props = FaceProps | { faceDown: true; card?: never };

/** Backs render without constructing a face URL or exposing a rank in the DOM. */
export const PlayingCard = memo(function PlayingCard(props: Props) {
  if (props.faceDown)
    return (
      <span
        className="playing-card back"
        role="img"
        aria-label="Carta coperta"
      />
    );
  return <Face key={cardUrl(props.card)} {...props} />;
});
