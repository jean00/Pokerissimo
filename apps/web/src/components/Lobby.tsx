import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Copy,
  Crown,
  LogOut,
  Play,
  Settings2,
  Trophy,
  Users,
} from "lucide-react";
import { lobbyConfig } from "@poker/engine";
import { useUI } from "../store.ts";
import {
  Avatar,
  Awards,
  chips,
  Membership,
  playerName,
  titles,
  type ConnectedProps,
} from "./common.tsx";

/** Use the accepted settings from each snapshot instead of optimistic stakes. */
function Settings({ view, send }: ConnectedProps) {
  const { snapshot: s, seconds, host } = view;
  const { config: c } = s;
  const local = c.mode === "cpu";
  const italian = c.variant === "italiana";
  const small = italian ? c.ante : c.smallBlind;
  const big = italian ? 1000 : c.bigBlind;
  const open = useUI((state) => state.open);
  const policy = useUI((state) => state.policy);
  const chooseBot = useUI((state) => state.chooseBot);
  const deck = useUI((state) => state.deck);
  const chooseDeck = useUI((state) => state.chooseDeck);
  const [size, setSize] = useState(c.maxPlayers);
  const editable = s.viewerSeat !== null && host === s.viewerSeat;
  const setup = s.phase === "waiting" && editable;
  return (
    <aside className="glass p-6">
      <h2 className="flex items-center gap-2 border-b border-line pb-4 text-[22px]">
        <Settings2 className="gold-text" />
        Impostazioni Tavolo
      </h2>
      <fieldset disabled={!editable} className="grid gap-5 pt-5">
        <div>
          <label className="row caption" htmlFor="capacity">
            Giocatori massimi <b className="accent font-mono">{size}</b>
          </label>
          <input
            id="capacity"
            type="range"
            min={2}
            max={10}
            value={size}
            disabled={!setup || (!local && s.seats.length > 1)}
            onChange={(e) => setSize(e.currentTarget.valueAsNumber)}
          />
          <div className="row caption">
            <span>2</span>
            <span>6</span>
            <span>10</span>
          </div>
          {size !== c.maxPlayers && (
            <button
              className="btn mt-2 w-full"
              disabled={!setup || (!local && s.seats.length > 1)}
              onClick={() =>
                open(
                  local
                    ? { ...c, maxPlayers: size }
                    : lobbyConfig("multiplayer", c.variant, size),
                )
              }
            >
              {local
                ? `Applica ${size} posti`
                : `Apri ${c.variant.toUpperCase()}-${size}`}
            </button>
          )}
        </div>
        <fieldset disabled={!local || !setup}>
          <legend>Stack iniziale / Buy-in</legend>
          <div className="segments">
            {(local ? [1000, 2500, 5000, 10000] : [c.startingStack]).map(
              (amount) => (
                <button
                  key={amount}
                  aria-pressed={c.startingStack === amount}
                  onClick={() => open({ ...c, startingStack: amount })}
                >
                  {chips(amount)}
                </button>
              ),
            )}
          </div>
        </fieldset>
        <fieldset>
          <legend>{italian ? "Ante" : "Bui"}</legend>
          <div className="segments">
            {[5, 10, 25, 50].map((amount) => (
              <button
                key={amount}
                aria-pressed={
                  small === amount && (italian || big === amount * 2)
                }
                onClick={() =>
                  send({
                    type: "settings",
                    seconds,
                    smallBlind: amount,
                    bigBlind: amount * 2,
                  })
                }
              >
                {italian ? amount : `${amount} / ${amount * 2}`}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Timer di turno</legend>
          <div className="segments">
            {[15, 30, 60, 120].map((value) => (
              <button
                key={value}
                aria-pressed={seconds === value}
                onClick={() =>
                  send({
                    type: "settings",
                    seconds: value,
                    smallBlind: small,
                    bigBlind: big,
                  })
                }
              >
                {value}s
              </button>
            ))}
          </div>
        </fieldset>
        <details>
          <summary>Valori personalizzati</summary>
          <form
            className="mt-3 grid grid-cols-2 gap-2"
            key={`${small}-${big}-${seconds}`}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              send({
                type: "settings",
                smallBlind: Number(data.get("small")),
                bigBlind: italian ? 1000 : Number(data.get("big")),
                seconds: Number(data.get("time")),
              });
            }}
          >
            <label>
              {italian ? "Ante" : "Buio piccolo"}
              <input
                type="number"
                min={1}
                max={999}
                required
                name="small"
                defaultValue={small}
              />
            </label>
            {!italian && (
              <label>
                Buio grande
                <input
                  type="number"
                  min={2}
                  max={1000}
                  required
                  name="big"
                  defaultValue={big}
                />
              </label>
            )}
            <label>
              Secondi
              <input
                type="number"
                name="time"
                min={5}
                max={120}
                required
                defaultValue={seconds}
              />
            </label>
            <button className="btn self-end">Applica</button>
          </form>
        </details>
        {italian && editable && (
          <fieldset>
            <legend>Mazzo italiano</legend>
            <div className="segments">
              <button
                aria-pressed={deck === "stripped"}
                onClick={() => chooseDeck("stripped")}
              >
                Ridotto
              </button>
              <button
                aria-pressed={deck === "full"}
                onClick={() => chooseDeck("full")}
              >
                52 carte
              </button>
            </div>
          </fieldset>
        )}
        {local && (
          <fieldset>
            <legend>Strategia bot CPU</legend>
            <div className="segments">
              {(
                [
                  ["caller", "Caller"],
                  ["mixed", "Mista"],
                  ["tight-passive", "Prudente"],
                  ["aggressive", "Aggressiva"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={policy === key}
                  onClick={() => chooseBot(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        )}
      </fieldset>
    </aside>
  );
}

/** Waiting seats, invitations and controls mirror the connected room. */
export function Lobby({ view, send }: ConnectedProps) {
  const { snapshot: s, host } = view;
  const { config, seats, viewerSeat, tableId } = s;
  const local = config.mode === "cpu";
  const code = tableId.toUpperCase();
  const exit = useUI((state) => state.exit);
  const deck = useUI((state) => state.deck);
  const [notice, setNotice] = useState("");
  const players = new Map(seats.map((p) => [p.seat, p]));
  const winner =
    view.winnerSeat === null ? undefined : players.get(view.winnerSeat);
  const showResult = !!winner;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (showResult) {
      useUI.getState().show(null);
      heading.current?.focus();
    }
  }, [showResult]);
  const enough =
    seats.filter((p) => p.stack && p.status !== "away").length >= 2;
  const own = seats.find((p) => p.seat === viewerSeat);
  /** Clipboard access may be unavailable outside secure contexts. */
  async function invite() {
    try {
      await navigator.clipboard.writeText(code);
      setNotice("Codice copiato");
    } catch (error) {
      if (!(error instanceof DOMException || error instanceof TypeError))
        throw error;
      setNotice(`Copia manualmente: ${code}`);
    }
  }
  if (winner) {
    const won = winner.seat === viewerSeat;
    return (
      <main className="ambient grid min-h-dvh place-items-center p-4">
        <section
          className="glass w-full max-w-md p-6 text-center sm:p-9"
          aria-labelledby="victory-title"
        >
          <div className="gold-text mx-auto mb-5 grid size-20 place-items-center rounded-full border border-gold/40 bg-gold/10">
            <Trophy className="size-10!" aria-hidden="true" />
          </div>
          <p className="caption mb-2 uppercase tracking-widest">
            {titles[config.variant]} · Fine partita
          </p>
          <h1
            id="victory-title"
            ref={heading}
            tabIndex={-1}
            className="text-3xl outline-none"
          >
            {won ? "Hai vinto!" : `${playerName(winner, null)} ha vinto!`}
          </h1>
          <div className="my-5 flex items-center justify-center gap-3">
            <Avatar seat={winner.seat} />
            <div className="text-left">
              <strong>
                {playerName(winner, null)}
                {won && " (Tu)"}
              </strong>
              <p className="money">{chips(winner.stack)} fiche</p>
            </div>
          </div>
          <p className="text-muted">È rimasto un solo giocatore al tavolo.</p>
          <Awards view={view} />
          <div className="mt-6 grid gap-3">
            <button className="btn gold" onClick={exit}>
              Torna al menu
            </button>
          </div>
        </section>
      </main>
    );
  }
  return (
    <div className="ambient flex min-h-dvh flex-col">
      <header className="row room-container py-6">
        <button className="pill" onClick={exit}>
          <ArrowLeft />
          Torna alla Lobby
        </button>
        <div className="flex flex-wrap items-center gap-3">
          {local ? (
            <span className="pill">
              <Bot />
              CPU
            </span>
          ) : (
            <button className="pill" onClick={invite}>
              Codice: <b className="money">{code}</b>
              <Copy />
            </button>
          )}
          <span className="pill accent">
            <span aria-hidden="true">♠</span>
            {titles[config.variant]}
          </span>
        </div>
        <span className="pill" role="status">
          <Users className="accent" />
          {seats.length} / {config.maxPlayers}
        </span>
      </header>
      <main className="room-container grid flex-1 items-start gap-6 py-2 pb-10 lg:grid-cols-[2.07fr_1fr]">
        <div>
          <div className="row mb-4">
            <div>
              <h1 className="text-[28px]">
                {local ? "Tavolo CPU" : "Tavolo Multiplayer"}
              </h1>
              <p className="text-muted">
                {own
                  ? local
                    ? "Configura il tavolo prima di distribuire le carte."
                    : "Invita gli amici con il codice del tavolo."
                  : "Modalità spettatore"}
              </p>
            </div>
            <span className="caption accent">
              {seats.length} occupati · {config.maxPlayers - seats.length}{" "}
              liberi
            </span>
          </div>
          <p className="gold-text" aria-live="polite">
            {notice}
          </p>
          <ol
            aria-label="Posti al tavolo"
            className="grid gap-4 sm:grid-cols-2"
          >
            {Array.from({ length: config.maxPlayers }, (_, i) => {
              const p = players.get(i);
              return (
                <li
                  key={i}
                  className={`room-seat ${!p ? "empty" : host === i ? "host" : ""}`}
                >
                  {p ? (
                    <>
                      <Avatar seat={i} />
                      <div className="min-w-0 grow">
                        <div className="flex items-center gap-1">
                          <strong className="truncate font-display text-lg">
                            {playerName(p, viewerSeat)}
                          </strong>
                          {host === i && (
                            <span className="gold-text flex items-center gap-1 text-xs">
                              <Crown size={14} />
                              Host
                            </span>
                          )}
                        </div>
                        <div className="caption font-mono">
                          Posto {i + 1} · {chips(p.stack)}
                        </div>
                      </div>
                      <span className="badge">
                        {p.status === "away" ? (
                          "Assente"
                        ) : p.stack ? (
                          <>
                            <CheckCircle2 size={13} />
                            Pronto
                          </>
                        ) : (
                          "Rebuy"
                        )}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="grow">Posto {i + 1}</span>
                      <button className="pill" onClick={invite}>
                        + Invita
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
        <Settings key={tableId} view={view} send={send} />
      </main>
      <footer className="sticky bottom-0 z-10 border-t border-line bg-ground/95 backdrop-blur-md">
        <div className="room-container row py-4">
          <button className="btn" onClick={exit}>
            <LogOut />
            Lascia Stanza
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <Membership view={view} send={send} />
            <span className="text-muted">
              {!enough
                ? "Minimo 2 giocatori per iniziare"
                : host !== viewerSeat
                  ? "In attesa dell’host"
                  : ""}
            </span>
            {own && viewerSeat === host && (
              <button
                className="btn gold"
                disabled={!enough}
                onClick={() =>
                  send(
                    config.variant === "italiana"
                      ? { type: "start", deck }
                      : { type: "start" },
                  )
                }
              >
                <Play />
                Inizia Partita
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
