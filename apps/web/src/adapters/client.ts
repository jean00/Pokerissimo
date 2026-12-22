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
  const messages: Record<ErrorCode, string> = {
    not_enough_players: "Servono due giocatori connessi con fiche disponibili.",
    stale_revision: "Il tavolo è cambiato. Controlla la situazione e riprova.",
    session_expired: "Prenotazione scaduta. Riapri il tavolo per rientrare.",
    illegal_bet: "Puntata non valida. Verifica lo stack e il rilancio minimo.",
    invalid_settings:
      "Controlla i valori: il buio grande deve superare quello piccolo.",
    not_host: "Questa azione è riservata all’host.",
    invalid_message: "Richiesta non valida.",
    already_joined: "Hai già effettuato l’accesso.",
    table_full: "Non ci sono posti liberi.",
    not_seated: "Prendi posto prima di giocare.",
    invalid_sequence: "Sequenza non valida. Riapri il tavolo.",
    already_seated: "Hai già un posto.",
    invalid_action: "Azione non valida.",
    unknown_seat: "Posto non disponibile.",
    wrong_phase: "Azione non disponibile in questa fase.",
    not_your_turn: "Non è il tuo turno.",
    invalid_deal: "Impossibile distribuire le carte con questo mazzo.",
    illegal_draw: "Controlla il numero di carte da cambiare.",
    chip_overflow: "Limite delle fiche superato.",
  };
  return messages[code];
}
