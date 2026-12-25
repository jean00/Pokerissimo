import { useEffect, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import type { Action } from "@poker/engine";
import { useUI } from "../store.ts";
import { chips, Membership, type ConnectedProps } from "./common.tsx";

interface Props extends ConnectedProps {
  selected: number[];
  pot: number;
}

/** Sizes are street totals; all-in remains available for a short raise. */
export function ActionDock({ view, send, selected, pot }: Props) {
  const { snapshot: s, price, minRaise, canRaise } = view;
  const me = s.seats.find((p) => p.seat === s.viewerSeat);
  const acting = !!me && s.actingSeat === me.seat;
  const due = me ? Math.min(me.stack, Math.max(0, price - me.streetBet)) : 0;
  const max = me ? me.stack + me.streetBet : 0;
  const min = Math.min(max, price + minRaise);
  const [amount, setAmount] = useState(min);
  const [confirm, setConfirm] = useState(false);
  const shortcuts = useUI((state) => state.prefs.shortcuts);
  const confirmAllIn = useUI((state) => state.prefs.confirmAllIn);
  const panel = useUI((state) => state.panel);
  const draw = s.phase === "draw";
  /** Require explicit confirmation for both an all-in call and a full-stack bet. */
  function act(action: Action) {
    if (
      confirmAllIn &&
      (action.type === "allIn" || (action.type === "call" && due === me?.stack))
    ) {
      setConfirm(true);
    } else send({ type: "action", action });
  }
  useEffect(() => {
    if (!shortcuts || !acting || panel || draw || confirm) return;
    /** Modified keys avoid stealing ordinary character navigation. */
    function key(event: KeyboardEvent) {
      if (!event.altKey || event.repeat || event.ctrlKey || event.metaKey)
        return;
      if (event.code === "KeyF" && due) act({ type: "fold" });
      else if (event.code === "KeyC") act({ type: due ? "call" : "check" });
      else return;
      event.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!me)
    return (
      <footer className="dock row">
        Modalità spettatore <Membership view={view} send={send} />
      </footer>
    );
  if (draw && acting)
    return (
      <footer className="dock row">
        <span aria-live="polite">
          {selected.length} carte selezionate per il cambio (0–{view.drawLimit})
        </span>
        <button
          className="btn gold"
          onClick={() => act({ type: "draw", discardIndices: selected })}
        >
          <ArrowLeftRight />
          {selected.length
            ? `Cambia ${selected.length} ${selected.length === 1 ? "carta" : "carte"}`
            : "Servito"}
        </button>
      </footer>
    );
  if (!acting)
    return (
      <footer className="dock text-center text-muted">
        {s.phase === "showdown"
          ? "Showdown"
          : me.status === "away"
            ? "Sei assente. Check o fold automatico, nessun cambio di carte."
            : me.status === "folded"
              ? "Hai fatto fold"
              : me.status === "waiting"
                ? "Giocherai dalla prossima mano"
                : `In attesa del posto ${s.actingSeat! + 1}`}
      </footer>
    );
  if (confirm)
    return (
      <footer className="dock row">
        <strong>Confermi l’All-In di {chips(me.stack)} fiche?</strong>
        <button className="btn" onClick={() => setConfirm(false)}>
          Annulla
        </button>
        <button
          className="btn gold"
          onClick={() => send({ type: "action", action: { type: "allIn" } })}
        >
          Conferma All-In
        </button>
      </footer>
    );
  return (
    <footer className="dock row">
      <div className="flex gap-2">
        <button
          disabled={!due}
          className="btn"
          onClick={() => act({ type: "fold" })}
        >
          Fold{shortcuts && " (Alt+F)"}
        </button>
        <button
          className="btn green"
          onClick={() => act({ type: due ? "call" : "check" })}
        >
          {due ? `Call ${chips(due)}` : "Check"}
          {shortcuts && " (Alt+C)"}
        </button>
      </div>
      {canRaise && (
        <div className="bet-controls flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["Min", min],
                ["1/2 Pot", price + Math.ceil((pot + due) / 2)],
                ["Pot", price + pot + due],
                ["All-In", max],
              ] as const
            ).map(([label, to]) => (
              <button
                className="preset"
                key={label}
                onClick={() => setAmount(Math.min(max, Math.max(min, to)))}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="range"
            className="max-w-36"
            min={min}
            max={max}
            value={amount}
            aria-label="Importo puntata"
            onChange={(e) => setAmount(e.currentTarget.valueAsNumber)}
          />
          <b className="money">{chips(amount)}</b>
          <button
            className="btn gold"
            onClick={() =>
              act(
                amount === max
                  ? { type: "allIn" }
                  : { type: price ? "raise" : "bet", to: amount },
              )
            }
          >
            {amount === max ? "Vai All-In" : price ? "Raise" : "Punta"}{" "}
            {chips(amount)}
          </button>
        </div>
      )}
    </footer>
  );
}
