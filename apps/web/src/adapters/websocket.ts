import type { TableConfig } from "@poker/engine";
import {
  ServerMessage,
  decode,
  type ClientMessage,
  type Command,
  type Request,
} from "@poker/protocol";
import { explain, type TableClient, type TableEvents } from "./client.ts";

/** In-memory tokens survive transport interruptions, not a deliberate table change. */
export class MultiplayerClient implements TableClient {
  #socket?: WebSocket;
  #retry?: number;
  #pending: Request | undefined;
  #events?: TableEvents;
  #seq = 0;
  #revision = -1;
  #tableId = "";

  /** Reconnect with bounded exponential backoff and replay only the outstanding request. */
  connect(config: TableConfig, events: TableEvents) {
    this.close();
    this.#events = events;
    this.#revision = -1;
    this.#pending = undefined;
    const url = new URL("/ws", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    let token: string | undefined;
    let attempts = 0;
    const open = () => {
      const socket = new WebSocket(url);
      this.#socket = socket;
      socket.onopen = () =>
        socket.send(
          JSON.stringify({
            v: 1,
            type: "join",
            variant: config.variant,
            maxPlayers: config.maxPlayers,
            token,
          } satisfies ClientMessage),
        );
      socket.onmessage = (event) => {
        const message =
          typeof event.data === "string"
            ? decode(ServerMessage, event.data)
            : null;
        if (!message || message.type === "error") {
          events.error(
            message
              ? explain(message.code)
              : "Risposta non valida. Riapri il tavolo.",
          );
          this.close();
        } else if (message.type === "welcome") {
          token = message.token;
          attempts = 0;
          this.#seq = message.lastSeq;
          if (this.#pending) socket.send(JSON.stringify(this.#pending));
        } else if (message.type === "receipt") {
          if (this.#pending?.seq !== message.seq) return;
          this.#pending = undefined;
          this.#seq = message.seq;
          if (message.error) events.error(explain(message.error));
        } else {
          const { snapshot } = message.view;
          if (snapshot.revision < this.#revision) return;
          this.#revision = snapshot.revision;
          this.#tableId = snapshot.tableId;
          events.update(message.view);
        }
      };
      socket.onclose = () => {
        this.#tableId = "";
        if (attempts >= 8)
          return events.error("Disconnessione. Riapri il tavolo.");
        events.error("Connessione persa. Riconnessione in corso…");
        this.#retry = window.setTimeout(
          open,
          Math.min(5000, 250 * 2 ** attempts++),
        );
      };
    };
    open();
  }

  /** Avoid speculation and duplicate submissions until the authority acknowledges. */
  send(command: Command) {
    if (!this.#tableId || this.#socket?.readyState !== WebSocket.OPEN) {
      return this.#events?.error("Attendi la connessione al tavolo.");
    }
    if (this.#pending)
      return this.#events?.error("Attendi la conferma dell’azione precedente.");
    this.#pending = {
      v: 1,
      type: "command",
      tableId: this.#tableId,
      expectedRevision: this.#revision,
      seq: this.#seq + 1,
      command,
    };
    this.#socket.send(JSON.stringify(this.#pending));
  }

  /** Intentional exits revoke the reservation rather than waiting for grace expiry. */
  close() {
    window.clearTimeout(this.#retry);
    this.#tableId = "";
    const socket = this.#socket;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = null;
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ v: 1, type: "leave" }));
    socket.close();
  }
}
