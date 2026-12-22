import { useLayoutEffect, useRef } from "react";
import {
  BookOpen,
  ChevronRight,
  LogOut,
  Play,
  Settings,
  X,
} from "lucide-react";
import { Category, italianProfile } from "@poker/engine";
import { hands } from "./hand.ts";
import { useUI } from "../store.ts";
import { titles } from "./common.tsx";

const labels = {
  menu: "Menu In-Game",
  settings: "Opzioni / Impostazioni",
  rules: "Scala dei Punti",
  log: "Registro del tavolo",
  leave: "Lascia il tavolo",
};

/** Rank examples illustrate the rules, never the current table's hands. */
function Rules() {
  const variant = useUI((s) => s.variant);
  const italian = variant === "italiana";
  const order = italian
    ? italianProfile(4).strongestFirst
    : [...Category.options].reverse();
  return (
    <>
      <div className="rule-note">
        <b className="accent">{titles[variant]}</b>
        <p>
          {italian
            ? "Cinque carte, due giri di puntate e un cambio. Scegli le carte da scartare oppure Servito. Il limite dipende dal mazzo."
            : "Combina le due carte personali con il flop, il turn e il river. Vince la migliore combinazione di cinque carte."}
        </p>
        <p className="mt-2">
          Nell’italiana il colore batte il full. Nel Texas Hold'em il full batte
          il colore.
        </p>
      </div>
      <ol>
        {order.map((key, i) => (
          <li
            key={key}
            className={`rank-row ${["flush", "fullHouse"].includes(key) ? "highlight" : ""}`}
          >
            <strong>
              {i + 1}. {hands[key][0]}
            </strong>
            <span className="flex gap-1">
              {hands[key][1].split(" ").map((example) => (
                <span key={example} className="mini">
                  {example}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
      <p className="caption">
        {italian
          ? "Parità: cuori, quadri, fiori, picche. La scala reale minima batte la massima, la massima la media e la media la minima."
          : "A parità di punto contano i kicker, non il seme. Le mani identiche dividono il piatto."}
      </p>
    </>
  );
}

/** Preferences affect only this client, never the shared turn clock. */
function Options() {
  const prefs = useUI((s) => s.prefs);
  const change = useUI((s) => s.change);
  return (
    <div className="options">
      <h3>Audio</h3>
      <label className="row">
        Volume principale{" "}
        <b className="money">{prefs.mute ? 0 : prefs.volume}%</b>
        <input
          type="range"
          min={0}
          max={100}
          value={prefs.mute ? 0 : prefs.volume}
          onChange={(e) =>
            change({ volume: e.currentTarget.valueAsNumber, mute: false })
          }
        />
      </label>
      {(
        [
          ["effects", "Effetti carte e fiche"],
          ["turnAlert", "Avviso sonoro turno"],
          ["shortcuts", "Scorciatoie Alt+F / Alt+C"],
          ["confirmAllIn", "Conferma prima di All-In"],
          ["fourColor", "Mazzo a 4 colori (Alto Contrasto)"],
          ["reduced", "Riduci animazioni"],
        ] as const
      ).map(([key, text]) => (
        <div key={key}>
          {key === "shortcuts" && <h3>Gameplay</h3>}
          {key === "fourColor" && <h3>Accessibilità e aspetto</h3>}
          <label className="row">
            {text}
            <input
              role="switch"
              type="checkbox"
              checked={prefs[key]}
              onChange={() => change({ [key]: !prefs[key] })}
            />
          </label>
        </div>
      ))}
      <div className="row mt-4">
        Colore dorso carte
        <div className="flex gap-2">
          {(
            [
              ["blue", "Blu"],
              ["green", "Verde"],
              ["black", "Nero"],
              ["gold", "Oro"],
            ] as const
          ).map(([key, text]) => (
            <button
              key={key}
              data-back={key}
              className="swatch"
              aria-label={text}
              aria-pressed={prefs.back === key}
              onClick={() => change({ back: key })}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** Native modal focus containment, Escape dismissal and focus restoration. */
export function Dialogs({ log }: { log: string[] }) {
  const panel = useUI((s) => s.panel);
  const show = useUI((s) => s.show);
  const exit = useUI((s) => s.exit);
  const ref = useRef<HTMLDialogElement>(null);
  const visible = panel !== null;
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !visible) return;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, [visible]);
  useLayoutEffect(() => {
    ref.current?.querySelector("button")?.focus();
  }, [panel]);
  if (!panel) return null;
  return (
    <dialog ref={ref} aria-labelledby="panel-title" onCancel={() => show(null)}>
      <div className="row mb-5 border-b border-line pb-4">
        <h2 id="panel-title" className="text-[22px]">
          {labels[panel]}
        </h2>
        <button className="icon" aria-label="Chiudi" onClick={() => show(null)}>
          <X />
        </button>
      </div>
      {panel === "menu" && (
        <div className="grid gap-3">
          <button className="btn gold" onClick={() => show(null)}>
            <Play />
            Riprendi Partita
          </button>
          <button className="btn" onClick={() => show("settings")}>
            <Settings />
            Impostazioni
            <ChevronRight className="ml-auto" />
          </button>
          <button className="btn" onClick={() => show("rules")}>
            <BookOpen />
            Classifica Punti / Regole
            <ChevronRight className="ml-auto" />
          </button>
          <button className="btn danger mt-5" onClick={() => show("leave")}>
            <LogOut />
            Torna alla Lobby
          </button>
          <p className="caption">
            Il timer continua anche quando il menu è aperto.
          </p>
        </div>
      )}
      {panel === "leave" && (
        <div className="grid gap-4">
          <p>
            Se esci durante una mano, lasci il posto e rischi di perdere le
            fiche già puntate.
          </p>
          <button className="btn danger" onClick={exit}>
            Lascia Stanza
          </button>
          <button className="btn" onClick={() => show(null)}>
            Annulla
          </button>
        </div>
      )}
      {panel === "settings" && <Options />}
      {panel === "rules" && <Rules />}
      {panel === "log" && (
        <ol className="space-y-2 font-mono text-xs">
          {log.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      )}
    </dialog>
  );
}
