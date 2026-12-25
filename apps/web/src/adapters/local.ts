import { cryptoRng, type TableConfig } from "@poker/engine";
import { TableSession, type Command, type Viewer } from "@poker/protocol";
import { strategies, type BotStrategy } from "./bots.ts";
import { explain, type TableClient, type TableEvents } from "./client.ts";

/** Local authority. Each strategy receives only its own projected view. */
export class LocalCpuClient implements TableClient {
  readonly #bots: readonly BotStrategy[];
  #timer?: number;
  #session: TableSession | undefined;
  #events?: TableEvents;
  #players: Viewer[] = [];

  /** Rotate the selected policies around the CPU seats. */
  constructor(bots: readonly BotStrategy[] = Object.values(strategies)) {
    if (!bots.length) throw new RangeError("At least one strategy is required");
    this.#bots = bots;
  }

  /** Create the local table without any transport dependency. */
  connect(config: TableConfig, events: TableEvents) {
    this.close();
    this.#events = events;
    const session = new TableSession(config, cryptoRng(globalThis.crypto));
    this.#session = session;
    this.#players = Array.from({ length: config.maxPlayers }, () =>
      session.join(),
    );
    this.#render();
  }

  /** Run the human's move through the same authority as every bot move. */
  send(command: Command) {
    if (!this.#session)
      return this.#events?.error("Apri un tavolo prima di giocare.");
    const error = this.#session.command(this.#players[0]!, command);
    if (error) return this.#events!.error(explain(error));
    this.#render();
  }

  /** Schedule one move at a time so long all-CPU sequences never block rendering. */
  #render() {
    window.clearTimeout(this.#timer);
    const session = this.#session!;
    const view = session.view(this.#players[0]!);
    this.#events!.update(view);
    const turn = view.snapshot.actingSeat;
    const bot = turn !== null && turn !== 0;
    const delay = bot ? 500 : view.deadline === null ? null : Math.max(0, view.deadline - Date.now());
    if (delay === null) return;
    this.#timer = window.setTimeout(
      () => {
        if (bot && (view.deadline === null || Date.now() < view.deadline)) {
          const player = this.#players[turn]!;
          const choose = this.#bots[(turn - 1) % this.#bots.length]!;
          const action = choose(session.view(player));
          const error = session.command(player, { type: "action", action });
          if (error === "stale_revision") session.expire();
          else if (error)
            return this.#events!.error(`CPU ${turn + 1}: ${explain(error)}`);
        } else session.expire();
        this.#render();
      },
      delay,
    );
  }

  /** Cancel pending CPU moves on table changes. */
  close() {
    window.clearTimeout(this.#timer);
    this.#session = undefined;
  }
}
