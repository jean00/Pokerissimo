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
function Face({ card }: { card: Card }) {
  const fourColor = useUI((s) => s.prefs.fourColor);
  const url = cardUrl(card);
  const [remote, setRemote] = useState(() => ready.has(url));
  const rank = ["J", "Q", "K", "A"][card.rank - 11] ?? card.rank;
  const suit = suits[card.suit][1];
  return (
    <span
      className={`playing-card ${card.suit}${fourColor ? " four" : ""}`}
      role="img"
      aria-label={cardName(card)}
    >
      <svg
        viewBox="0 0 70 100"
        aria-hidden="true"
        fill="currentColor"
        fontFamily="Georgia,serif"
        fontWeight="bold"
      >
        {[0, 180].map((angle) => (
          <g key={angle} transform={`rotate(${angle} 35 50)`}>
            <text x="11" y="18" textAnchor="middle" fontSize="17">
              {rank}
            </text>
            <text x="11" y="34" textAnchor="middle" fontSize="16">
              {suit}
            </text>
          </g>
        ))}
        <text x="35" y="64" textAnchor="middle" fontSize="40">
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

type Props =
  { card: Card; faceDown?: boolean } | { faceDown: true; card?: never };

/** Backs render without constructing a face URL or exposing a rank in the DOM. */
export const PlayingCard = memo(function PlayingCard(props: Props) {
  if (props.faceDown)
    return (
      <span className="playing-card back" role="img" aria-label="Carta coperta">
        <svg
          viewBox="0 0 70 100"
          aria-hidden="true"
          fill="none"
          stroke="white"
          strokeWidth="2"
        >
          <rect x="9" y="9" width="52" height="82" rx="4" />
          <circle cx="35" cy="50" r="16" />
          <path d="m35 38 9 12-9 12-9-12z" />
        </svg>
      </span>
    );
  return <Face key={cardUrl(props.card)} card={props.card} />;
});
