import { memo, useEffect, useState } from "react";
import {
  BookOpen,
  Coins,
  Maximize,
  Menu,
  MessageSquareText,
} from "lucide-react";
import type { Card, PlayerSeat } from "@poker/engine";
import { useUI } from "../store.ts";
import {
  Avatar,
  Awards,
  chips,
  phases,
  playerName,
  Sound,
  titles,
  type ConnectedProps,
} from "./common.tsx";
import { PlayingCard, cardName } from "./PlayingCard.tsx";
import { ActionDock } from "./ActionDock.tsx";
import { handLabel } from "./hand.ts";

/** Recompute from the authority deadline after background tab throttling. */
function Clock({ deadline }: { deadline: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <b className="timer" role="timer">
      {Math.max(0, Math.ceil((deadline - now) / 1000))}s
    </b>
  );
}

interface PodProps {
  seat: number;
  slot: number;
  name: string;
  status: PlayerSeat["status"] | undefined;
  stack: number | undefined;
  bet: number;
  count: number;
  dealer: boolean;
  hero: boolean;
  deadline: number | null;
  revealed: readonly Card[] | undefined;
}

/** Slots rotate around the viewer; no opponent faces are inferred from hidden data. */
const Pod = memo(function Pod({
  seat,
  slot,
  name,
  stack,
  count,
  bet,
  status,
  hero,
  deadline,
  dealer,
  revealed,
}: PodProps) {
  const label =
    status === "allIn"
      ? "All-In"
      : status === "folded"
        ? "Fold"
        : status === "away"
          ? "Assente"
          : stack === 0
            ? "Fuori"
            : "";
  return (
    <li
      data-slot={slot}
      className={`pod ${hero ? "hero" : ""} ${deadline ? "acting" : ""}`}
    >
      <div className="pod-body">
        {dealer && (
          <b className="dealer" aria-label="Dealer">
            D
          </b>
        )}
        <Avatar seat={seat} />
        <div className="min-w-0 grow">
          <div className="truncate font-semibold">
            <span className="sr-only">Posto {seat + 1}: </span>
            {name}
          </div>
          {stack !== undefined && <div className="money">{chips(stack)}</div>}
        </div>
        {hero && bet > 0 && (
          <span className="tag" aria-label={`Puntata ${bet}`}>
            {chips(bet)}
          </span>
        )}
        {deadline ? (
          <Clock key={deadline} deadline={deadline} />
        ) : (
          label && <span className="tag">{label}</span>
        )}
      </div>
      {!hero && (
        <div className="pod-cards">
          {revealed
            ? revealed.map((card, i) => <PlayingCard key={i} card={card} />)
            : status !== "folded" &&
              Array.from({ length: count }, (_, i) => (
                <PlayingCard key={i} faceDown />
              ))}
          {bet > 0 && <span className="money">{chips(bet)}</span>}
        </div>
      )}
    </li>
  );
});

/** Render only the current viewer projection, including public showdown cards. */
export function GameTable({ view, send }: ConnectedProps) {
  const { snapshot: s, deadline } = view;
  const show = useUI((state) => state.show);
  const [selected, setSelected] = useState<number[]>([]);
  const [fullscreenError, setFullscreenError] = useState(false);
  const own = s.viewerSeat;
  const drawing = own !== null && own === s.actingSeat && s.phase === "draw";
  const italian = s.config.variant === "italiana";
  const settled = s.phase === "complete";
  const pot = (settled ? view.awards : s.pots).reduce(
    (n, p) => n + p.amount,
    0,
  );
  const seats = new Map(s.seats.map((p) => [p.seat, p]));
  const combination =
    own !== null && seats.get(own)?.status !== "folded" ? handLabel(s) : null;
  const reveals = new Map(s.revealed.map((p) => [p.seat, p.cards]));
  const count = s.config.maxPlayers;
  const phase = phases[s.phase];
  /** Preserve the hand when the browser disallows fullscreen. */
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      setFullscreenError(false);
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof DOMException))
        throw error;
      setFullscreenError(true);
    }
  }
  return (
    <div className="game-screen">
      <header className="row mx-auto w-full max-w-6xl">
        <div className="flex items-center gap-2">
          <button
            className="icon"
            aria-label="Menu"
            onClick={() => show("menu")}
          >
            <Menu />
          </button>
          <span className="pill">
            Stanza{" "}
            <b className="money">
              {s.config.mode === "cpu" ? "CPU" : s.tableId.toUpperCase()}
            </b>
          </span>
        </div>
        <h1 className="pill">
          <span className={italian ? "gold-text" : "accent"}>●</span>
          {titles[s.config.variant]} · {italian ? "5 Carte" : "No-Limit"}
        </h1>
        <div className="flex gap-2">
          <button
            className="icon"
            aria-label="Regole"
            onClick={() => show("rules")}
          >
            <BookOpen />
          </button>
          <button
            className="icon"
            aria-label="Registro"
            onClick={() => show("log")}
          >
            <MessageSquareText />
          </button>
          <Sound />
          {document.fullscreenEnabled && (
            <button
              className="icon"
              aria-label="Schermo intero"
              onClick={fullscreen}
            >
              <Maximize />
            </button>
          )}
        </div>
      </header>
      {fullscreenError && <p role="alert">Schermo intero non disponibile.</p>}
      <main className="stage">
        <div className="arena">
          <div className="felt">
            <div className="center">
              <div
                role="status"
                className="grid justify-items-center gap-1"
                aria-atomic="true"
              >
                <strong className="phase">{phase}</strong>
                <div className="pot">
                  <Coins size={16} />
                  Piatto: <b className="money">{chips(pot)}</b>
                </div>
                <span className="sr-only">
                  {s.actingSeat !== null && `Turno: posto ${s.actingSeat + 1}`}
                </span>
              </div>
              {italian ? (
                <div className="pack">
                  <PlayingCard faceDown />
                  <div>
                    Mazzo{" "}
                    {s.config.variant === "italiana" &&
                      s.config.rules &&
                      `${(15 - s.config.rules.lowestRank) * 4} carte`}
                    {drawing && <p>Seleziona fino a {view.drawLimit} carte</p>}
                  </div>
                </div>
              ) : (
                <div className="board" aria-label="Carte comuni">
                  {["Flop", "Flop", "Flop", "Turn", "River"].map((name, i) =>
                    s.board[i] ? (
                      <PlayingCard key={i} card={s.board[i]} />
                    ) : (
                      <span key={i} className="slot">
                        {name}
                      </span>
                    ),
                  )}
                </div>
              )}
            </div>
          </div>
          <ol aria-label="Posti al tavolo">
            {Array.from({ length: count }, (_, seat) => {
              const p = seats.get(seat);
              const relative = (seat - (own ?? 0) + count) % count;
              return (
                <Pod
                  key={seat}
                  seat={seat}
                  slot={Math.round((relative * 10) / count)}
                  hero={seat === own}
                  name={p ? playerName(p, own) : `Posto ${seat + 1}`}
                  stack={p?.stack}
                  status={p?.status}
                  bet={p?.streetBet ?? 0}
                  count={p?.cardCount ?? 0}
                  dealer={seat === s.dealerSeat}
                  deadline={seat === s.actingSeat ? deadline : null}
                  revealed={reveals.get(seat)}
                />
              );
            })}
          </ol>
          <div className="hand" role="group" aria-label="Le tue carte">
            {s.ownCards.map((card, i) =>
              drawing ? (
                <button
                  key={i}
                  aria-pressed={selected.includes(i)}
                  aria-label={`Cambia ${cardName(card)}`}
                  disabled={
                    !selected.includes(i) && selected.length >= view.drawLimit
                  }
                  onClick={() =>
                    setSelected((prev) =>
                      prev.includes(i)
                        ? prev.filter((n) => n !== i)
                        : [...prev, i],
                    )
                  }
                >
                  <PlayingCard card={card} />
                </button>
              ) : (
                <PlayingCard key={i} card={card} />
              ),
            )}
          </div>
        </div>
        <div
          className="mt-3 flex min-h-7 justify-center"
          aria-live="polite"
          aria-atomic="true"
        >
          {combination && (
            <span className="badge px-4! text-sm!" data-testid="hand-rank">
              <span className="sr-only">La tua combinazione: </span>
              {combination}
            </span>
          )}
        </div>
      </main>
      {settled ? (
        <footer className="dock row">
          <Awards view={view} />
          <div className="flex flex-wrap items-center gap-3">
            <span role="status">
              {own !== null && view.pendingRebuys.includes(own)
                ? "Hai esaurito le fiche."
                : view.pendingRebuys.length
                  ? "In attesa dei rebuy"
                  : deadline
                    ? "Prossima mano tra"
                    : "In attesa di giocatori"}
            </span>
            {deadline !== null && <Clock key={deadline} deadline={deadline} />}
            {own !== null && view.pendingRebuys.includes(own) && (
              <button
                className="btn gold"
                onClick={() => send({ type: "rebuy" })}
              >
                Rebuy · {chips(s.config.startingStack)}
              </button>
            )}
            {own !== null && (
              <button
                className="btn"
                onClick={() => send({ type: "leaveSeat" })}
              >
                Ritirati
              </button>
            )}
          </div>
        </footer>
      ) : (
        <ActionDock
          key={`${s.phase}-${s.actingSeat}-${deadline}`}
          view={view}
          send={send}
          selected={selected}
          pot={pot}
        />
      )}
    </div>
  );
}
