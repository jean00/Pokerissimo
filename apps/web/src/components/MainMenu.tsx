import { useState } from "react";
import {
  BookOpen,
  Bot,
  Check,
  ChevronRight,
  CirclePlus,
  Coins,
  KeyRound,
  Settings,
  Spade,
} from "lucide-react";
import { lobbyConfig } from "@poker/engine";
import { useUI } from "../store.ts";
import { chips, Sound, titles } from "./common.tsx";

/** Decorative variant emblems are not dealt hands. */
function Emblem({ italian }: { italian: boolean }) {
  return (
    <span className="emblem" aria-hidden="true">
      <svg width="160" height="88" viewBox="0 0 160 88">
        {(italian ? [-14, -7, 0, 7, 14] : [-8, 8]).map((angle, i, all) => {
          const last = i === all.length - 1;
          return (
            <g
              key={angle}
              transform={`translate(${italian ? 49 + 16 * i : 58 + 44 * i} ${italian ? 39 + Math.abs(angle) / 2 : 44}) rotate(${angle}) scale(${italian ? 0.8 : 1})`}
            >
              <rect
                x="-24"
                y="-34"
                width="48"
                height="68"
                rx="6"
                fill={last ? "#14161b" : "#1a1c20"}
                stroke={last ? "#eab308" : "#45474b"}
                strokeWidth="1.5"
              />
              {(!italian || last) && (
                <>
                  <text
                    x="-16"
                    y="-18"
                    fontSize="12"
                    fontWeight="700"
                    fill={last ? "#eab308" : "white"}
                  >
                    {!italian && last ? "K" : "A"}
                  </text>
                  <text
                    textAnchor="middle"
                    y="10"
                    fontSize="28"
                    fill={!italian && last ? "#eab308" : "#22c55e"}
                  >
                    {italian ? "●" : last ? "♦" : "♠"}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
    </span>
  );
}

/** Resolve the server's actual variant-capacity identifier instead of a mock invite. */
export function MainMenu() {
  const variant = useUI((s) => s.variant);
  const select = useUI((s) => s.select);
  const open = useUI((s) => s.open);
  const show = useUI((s) => s.show);
  const [error, setError] = useState("");
  const config = lobbyConfig("multiplayer", variant, 10);
  return (
    <div className="ambient">
      <div className="mx-auto flex min-h-dvh max-w-5xl flex-col justify-between gap-6 px-4 py-6 xl:px-0">
        <header className="row py-2">
          <div className="flex items-center gap-3">
            <span className="brand">
              <Spade fill="currentColor" />
            </span>
            <div>
              <b className="font-display text-lg">Pokerissimo</b>
              <p className="caption">Sala poker</p>
            </div>
          </div>
          <div className="flex items-center gap-2 md:gap-4">
            <span className="pill hidden! sm:inline-flex!">
              Stack iniziale <Coins className="gold-text" />
              <b className="money">{chips(config.startingStack)}</b>
            </span>
            <Sound />
            <button
              className="icon"
              aria-label="Impostazioni"
              onClick={() => show("settings")}
            >
              <Settings />
            </button>
          </div>
        </header>
        <main className="grid gap-6 md:gap-8">
          <div className="mx-auto max-w-xl text-center">
            <h1 className="text-[28px] leading-tight md:text-[40px]">
              Scegli il tuo tavolo
            </h1>
            <p className="mt-2 text-base text-muted">
              Seleziona la variante di gioco e avvia una partita contro la CPU o
              con i tuoi amici.
            </p>
          </div>
          <section
            className="grid gap-6 md:grid-cols-2"
            aria-label="Varianti di poker"
          >
            {(["holdem", "italiana"] as const).map((key) => (
              <button
                key={key}
                className="glass mode-card"
                aria-pressed={variant === key}
                aria-label={titles[key]}
                onClick={() => select(key)}
              >
                <span className="row items-start!">
                  <span>
                    <span className="caption">
                      {key === "holdem"
                        ? "2–10 giocatori, No-Limit"
                        : "5-card draw, regole italiane"}
                    </span>
                    <strong className="mt-1 block font-display text-[28px] leading-[34px]">
                      {titles[key]}
                    </strong>
                  </span>
                  <span className="selected-mark">
                    {variant === key && <Check />}
                  </span>
                </span>
                <Emblem italian={key === "italiana"} />
                <span className="text-muted">
                  {key === "holdem"
                    ? "Due carte coperte personali e cinque carte comuni sul panno verde. Strategia pura senza limiti di puntata."
                    : "Cinque carte coperte, un giro di cambio e la tradizione classica del tavolo italiano con mazzo ridotto."}
                </span>
              </button>
            ))}
          </section>
          <section
            className="glass grid gap-4 p-4 lg:grid-cols-12"
            aria-label="Azioni di gioco"
          >
            <button
              className="btn green lg:col-span-3"
              onClick={() => open(lobbyConfig("cpu", variant, 10))}
            >
              <Bot />
              Gioca contro CPU
            </button>
            <button
              className="btn gold lg:col-span-4"
              onClick={() => open(config)}
            >
              <CirclePlus />
              Crea Tavolo Multiplayer
            </button>
            <form
              className="flex flex-wrap gap-2 lg:col-span-5"
              onSubmit={(e) => {
                e.preventDefault();
                const code = String(new FormData(e.currentTarget).get("code"))
                  .trim()
                  .toLowerCase();
                const match = /^(holdem|italiana)-(10|[2-9])$/.exec(code);
                if (!match)
                  return setError(
                    "Codice non valido. Usa HOLDEM-2 … HOLDEM-10 oppure ITALIANA-2 … ITALIANA-10.",
                  );
                open(
                  lobbyConfig(
                    "multiplayer",
                    match[1] === "holdem" ? "holdem" : "italiana",
                    Number(match[2]),
                  ),
                );
              }}
            >
              <label className="code-field">
                <KeyRound />
                <input
                  name="code"
                  maxLength={12}
                  aria-label="Codice stanza"
                  required
                  placeholder={`${variant.toUpperCase()}-10`}
                  onChange={() => setError("")}
                />
              </label>
              <button className="btn grow">Entra con Codice</button>
              {error && <span role="alert">{error}</span>}
            </form>
          </section>
          <button
            className="pill justify-self-center px-6!"
            onClick={() => show("rules")}
          >
            <BookOpen className="accent" />
            Come si gioca / Regole <ChevronRight />
          </button>
        </main>
        <footer className="row caption py-1">
          <span>Fiche virtuali · Fino a 10 giocatori</span>
          <span className="accent" aria-live="polite">
            Modalità attiva: {titles[variant]}
          </span>
        </footer>
      </div>
    </div>
  );
}
