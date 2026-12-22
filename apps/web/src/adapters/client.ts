import type { TableConfig } from "@poker/engine";
import type { Command, ErrorCode, View } from "@poker/protocol";

export interface TableEvents {
  update: (view: View) => void;
  error: (reason: string) => void;
}

export interface TableClient {
  connect: (config: TableConfig, events: TableEvents) => void;
  send: (command: Command) => void;
  close: () => void;
}

/** Translate protocol codes without displaying untrusted server text. */
export function explain(code: ErrorCode) {
  const messages: Partial<Record<ErrorCode, string>> = {
    not_enough_players: "Two funded, connected players are required.",
    stale_revision: "The table changed. Review the new state and try again.",
    session_expired: "Seat reservation expired. Open the table to join again.",
    illegal_bet: "Illegal bet. Check your stack, the price and minimum raise.",
    invalid_settings: "Check the stakes and turn time. The big blind must exceed the small blind.",
    not_host: "Only the host can do that.",
  };
  return messages[code] ?? `Table request rejected: ${code.replaceAll("_", " ")}.`;
}
