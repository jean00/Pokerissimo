import { Volume2, VolumeX } from "lucide-react";
import type { PlayerSeat } from "@poker/engine";
import type { Command, View } from "@poker/protocol";
import { useUI } from "../store.ts";

export interface ConnectedProps {
  view: View;
  send: (command: Command) => void;
}
export const titles = {
  holdem: "Texas Hold'em",
  italiana: "Poker all'italiana",
};
export const phases = {
  waiting: "In attesa",
  preflop: "Pre-flop",
  flop: "Flop",
  turn: "Turn",
  river: "River",
  beforeDraw: "Prima puntata",
  draw: "Cambio carte",
  afterDraw: "Puntata finale",
  showdown: "Showdown",
  complete: "Fine mano",
};
export const chips = new Intl.NumberFormat("it-IT", { useGrouping: "always" })
  .format;

/** Report the actual winners, including ties and side pots. */
export function Awards({ view }: Pick<ConnectedProps, "view">) {
  const { seats, viewerSeat } = view.snapshot;
  const names = new Map(seats.map((p) => [p.seat, playerName(p, viewerSeat)]));
  return (
    <div aria-live="polite">
      {view.awards.map((award, i) => (
        <p key={i}>
          Piatto {i + 1}: <b className="money">{chips(award.amount)}</b>
          {" · "}
          {award.winners
            .map((n) => names.get(n) ?? `Posto ${n + 1}`)
            .join(", ")}
        </p>
      ))}
    </div>
  );
}

/** Use the server's seat identity; never manufacture a profile. */
export function playerName(player: PlayerSeat, viewer: number | null) {
  if (player.seat === viewer) return "Tu";
  return player.controller === "cpu"
    ? player.name
    : `Giocatore ${player.seat + 1}`;
}

/** Local monogram badges substitute for photos until accounts are supported. */
export function Avatar({ seat }: { seat: number }) {
  return (
    <span
      aria-hidden="true"
      className="avatar"
      style={{ backgroundColor: `hsl(${155 + seat * 39} 35% 23%)` }}
    >
      {seat + 1}
    </span>
  );
}

/** Shared toolbar audio control. */
export function Sound() {
  const mute = useUI((s) => s.prefs.mute);
  const change = useUI((s) => s.change);
  return (
    <button
      className="icon"
      aria-label={mute ? "Attiva audio" : "Disattiva audio"}
      onClick={() => change({ mute: !mute })}
    >
      {mute ? <VolumeX /> : <Volume2 />}
    </button>
  );
}

/** Spectators can request the next free seat; only human players can leave one. */
export function Membership({ view: { snapshot: s }, send }: ConnectedProps) {
  if (s.config.mode === "cpu") return null;
  return s.viewerSeat === null ? (
    <button
      className="btn green"
      disabled={s.seats.length === s.config.maxPlayers}
      onClick={() => send({ type: "takeSeat" })}
    >
      Prendi posto
    </button>
  ) : (
    <button className="btn" onClick={() => send({ type: "leaveSeat" })}>
      Lascia posto
    </button>
  );
}
