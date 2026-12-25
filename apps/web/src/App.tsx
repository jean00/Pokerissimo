import { useEffect, useRef, useState } from "react";
import type { View } from "@poker/protocol";
import { useUI } from "./store.ts";
import type { TableClient } from "./adapters/client.ts";
import { strategies } from "./adapters/bots.ts";
import { LocalCpuClient } from "./adapters/local.ts";
import { MultiplayerClient } from "./adapters/websocket.ts";
import { MainMenu } from "./components/MainMenu.tsx";
import { Dialogs } from "./components/Dialogs.tsx";
import { Lobby } from "./components/Lobby.tsx";
import { GameTable } from "./components/GameTable.tsx";
import { preloadDeck } from "./components/PlayingCard.tsx";
import { chips, phases, type ConnectedProps } from "./components/common.tsx";

/** Audio is synthesized locally only after a user gesture. */
function useTableAudio() {
  const audio = useRef<AudioContext | null>(null);
  useEffect(() => {
    const enable = () => {
      if (!useUI.getState().prefs.mute && window.AudioContext)
        audio.current ??= new AudioContext();
    };
    window.addEventListener("pointerdown", enable);
    window.addEventListener("keydown", enable);
    return () => {
      window.removeEventListener("pointerdown", enable);
      window.removeEventListener("keydown", enable);
      void audio.current?.close();
    };
  }, []);
  return (turn: boolean) => {
    const ctx = audio.current;
    const prefs = useUI.getState().prefs;
    if (
      !ctx ||
      prefs.mute ||
      !prefs.volume ||
      !(turn ? prefs.turnAlert : prefs.effects)
    )
      return;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = turn ? 740 : 300;
    gain.gain.value = prefs.volume / 1200;
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.13);
    tone.connect(gain).connect(ctx.destination);
    tone.start();
    tone.stop(ctx.currentTime + 0.14);
  };
}

/** Only own one live adapter; replacing a table clears its private projection. */
export function App() {
  const config = useUI((s) => s.config);
  const exit = useUI((s) => s.exit);
  const reduced = useUI((s) => s.prefs.reduced);
  const back = useUI((s) => s.prefs.back);
  const [view, setView] = useState<View | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState("");
  const client = useRef<TableClient | null>(null);
  const sound = useTableAudio();
  useEffect(preloadDeck, []);
  useEffect(() => {
    setView(null);
    setError("");
    setLog([]);
    if (!config) return;
    const adapter =
      config.mode === "multiplayer"
        ? new MultiplayerClient()
        : new LocalCpuClient([
            (bot) => {
              const policy = useUI.getState().policy;
              const all = Object.values(strategies);
              return (
                policy === "mixed"
                  ? all[(bot.snapshot.viewerSeat! - 1) % all.length]!
                  : strategies[policy]
              )(bot);
            },
          ]);
    client.current = adapter;
    let previous: View | undefined;
    adapter.connect(config, {
      error: setError,
      update(next) {
        const s = next.snapshot;
        setView(next);
        setError("");
        if (previous?.snapshot.revision === s.revision) return;
        if ((next.deadline !== previous?.deadline || s.actingSeat !== previous?.snapshot.actingSeat) && s.phase !== "waiting") {
          sound(s.viewerSeat !== null && s.actingSeat === s.viewerSeat);
        }
        const pot = s.pots.reduce((sum, p) => sum + p.amount, 0);
        const line = `#${s.revision} · ${phases[s.phase]} · Piatto ${chips(pot)} · ${
          s.actingSeat === null
            ? `${s.seats.length} posti`
            : `Turno ${s.actingSeat + 1}`
        }`;
        setLog((history) => [line, ...history.slice(0, 49)]);
        previous = next;
      },
    });
    return () => {
      adapter.close();
      client.current = null;
    };
  }, [config]);
  const send: ConnectedProps["send"] = (command) =>
    client.current?.send(command);
  return (
    <div data-back={back} className={reduced ? "reduce" : ""}>
      {!config ? (
        <MainMenu />
      ) : !view ? (
        <main className="grid min-h-dvh place-content-center gap-4">
          <p role="status">Connessione al tavolo…</p>
          <button className="btn" onClick={exit}>
            Torna alla Lobby
          </button>
        </main>
      ) : view.snapshot.phase === "waiting" || view.winnerSeat !== null ? (
        <Lobby view={view} send={send} />
      ) : (
        <GameTable view={view} send={send} />
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
          <button className="pill" onClick={() => setError("")}>
            Chiudi
          </button>
        </div>
      )}
      <Dialogs log={log} />
    </div>
  );
}
