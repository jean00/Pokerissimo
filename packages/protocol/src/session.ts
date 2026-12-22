import {
  applyAction,
  createState,
  italianProfile,
  prepareDeal,
  waitingSeat,
  type EngineAction,
  type PlayerSeat,
  type Rng,
  type State,
  type TableConfig,
} from "@poker/engine";
import { Command, View, type ErrorCode } from "./messages.ts";

interface Member {
  viewer: Viewer;
  stack: number;
  online: boolean;
  retired: boolean;
}

/** Connection-local identity. Only the authority assigns seat numbers. */
export interface Viewer {
  seat: number | null;
}

/** Shared single-writer authority for a local game or one WebSocket room. */
export class TableSession {
  readonly id: string;
  readonly #rng: Rng;
  readonly #members = new Map<number, Member>();
  #config: TableConfig;
  #game: State | undefined;
  #seconds = 30;
  #revision = 0;
  #deadline: number | null = null;
  #winnerSeat: number | null = null;
  readonly #pendingRebuys = new Set<number>();
  #deck: "full" | "stripped" | undefined;

  /** The caller owns entropy and scheduling; the reducer remains deterministic. */
  constructor(config: TableConfig, rng: Rng) {
    this.#config = config;
    this.#rng = rng;
    this.id = `${config.variant}-${config.maxPlayers}`;
  }

  /** Monotone state version, independent of each client's command sequence. */
  get revision() {
    return this.#revision;
  }
  /** Unrelated joins and reconnections never restart the acting player's clock. */
  get deadline() {
    return this.#deadline;
  }
  /** Settings are locked until all awards have been paid. */
  get idle() {
    return !this.#game || this.#game.phase === "complete";
  }
  /** Preserve host priority during the reconnection grace period. */
  get host() {
    return [...this.#members].find(([, m]) => !m.retired)?.[0] ?? null;
  }

  /** Seat a new guest if possible; full tables admit read-only spectators. */
  join(): Viewer {
    const viewer: Viewer = { seat: null };
    this.#takeSeat(viewer);
    return viewer;
  }

  /** Do not reuse a departing player's seat while its commitments are in play. */
  #takeSeat(viewer: Viewer): ErrorCode | undefined {
    if (viewer.seat !== null) return "already_seated";
    let seat = 0;
    while (this.#members.has(seat)) seat++;
    if (seat >= this.#config.maxPlayers) return "table_full";
    if (this.#winnerSeat !== null) {
      this.#game = undefined;
      this.#winnerSeat = null;
    }
    this.#members.set(seat, {
      viewer,
      online: true,
      retired: false,
      stack: this.#config.startingStack,
    });
    viewer.seat = seat;
    this.#betweenHands();
    this.#revision++;
  }

  /** A transport interruption reserves the seat without forcing an early fold. */
  connected(viewer: Viewer, online: boolean) {
    if (viewer.seat === null) return;
    this.#members.get(viewer.seat)!.online = online;
    this.#betweenHands();
    this.#revision++;
  }

  /** Explicit leave or grace expiry. Retain all-in claims until settlement. */
  leave(viewer: Viewer) {
    const seat = viewer.seat;
    if (seat === null) return;
    viewer.seat = null;
    if (this.#pendingRebuys.delete(seat) && !this.#pendingRebuys.size)
      this.#deadline = null;
    const member = this.#members.get(seat)!;
    member.retired = true;
    member.online = false;
    if (!this.idle && this.#game!.players.some((p) => p.seat === seat)) {
      this.#advance({ type: "presence", seat, presence: "sittingOut" });
    } else {
      this.#members.delete(seat);
      this.#betweenHands();
      this.#revision++;
    }
  }

  /** Enforce permissions even when a client bypasses the UI. */
  command(viewer: Viewer, command: Command): ErrorCode | undefined {
    if (!Command.safeParse(command).success) return "invalid_message";
    const seat = viewer.seat;
    if (command.type === "takeSeat") return this.#takeSeat(viewer);
    if (seat === null || !this.#members.get(seat)?.online) return "not_seated";
    if (command.type === "leaveSeat") {
      this.leave(viewer);
      return;
    }
    if (command.type === "action") {
      if (this.#game?.turn !== seat) return "not_your_turn";
      if (this.#deadline !== null && Date.now() >= this.#deadline)
        return "stale_revision";
      return this.#advance({ type: "move", seat, action: command.action });
    }
    if (!this.idle) return "wrong_phase";
    if (command.type === "rebuy") {
      const member = this.#members.get(seat)!;
      if (!this.#pendingRebuys.has(seat)) return "invalid_action";
      if (this.#deadline !== null && Date.now() >= this.#deadline)
        return "stale_revision";
      this.#pendingRebuys.delete(seat);
      if (!this.#pendingRebuys.size) this.#deadline = null;
      member.stack = this.#config.startingStack;
      this.#betweenHands();
      this.#revision++;
      return;
    }
    if (seat !== this.host) return "not_host";
    if (command.type === "settings") {
      const { smallBlind, bigBlind, seconds } = command;
      if (smallBlind >= bigBlind) return "invalid_settings";
      this.#seconds = seconds;
      this.#config =
        this.#config.variant === "holdem"
          ? { ...this.#config, smallBlind, bigBlind }
          : { ...this.#config, ante: smallBlind };
      this.#revision++;
      return;
    }
    if (this.#game) return "wrong_phase";
    return this.#deal(command.deck);
  }

  /** Rotate the button and rebuild the Italian pack for the funded seats. */
  #deal(deck: "full" | "stripped" | undefined): ErrorCode | undefined {
    const entries = [...this.#members]
      .filter(([, m]) => m.online && m.stack > 0)
      .map(([seat, m]) => ({ seat, stack: m.stack }));
    if (entries.length < 2) return "not_enough_players";
    let config = this.#config;
    if (config.variant === "italiana") {
      if (!deck) return "invalid_settings";
      config = {
        ...config,
        rules: italianProfile(entries.length, deck === "full"),
      };
    }
    const initial = {
      ...createState(config, entries),
      dealer: this.#game?.dealer ?? -1,
      lastBigBlind: this.#game?.lastBigBlind ?? null,
    };
    this.#deck = deck;
    return this.#advance(
      { type: "start", deal: prepareDeal(config, this.#rng) },
      initial,
    );
  }

  /** Reserved seats count towards victory but cannot play until reconnected. */
  #betweenHands() {
    if (this.#game?.phase !== "complete") return;
    if (this.#pendingRebuys.size) {
      if (this.#config.mode === "multiplayer")
        this.#deadline ??= Date.now() + 30_000;
      return;
    }
    const funded = [...this.#members].filter(([, member]) => member.stack > 0);
    if (!funded.length) this.#game = undefined;
    this.#winnerSeat = funded.length === 1 ? funded[0]![0] : null;
    if (funded.filter(([, member]) => member.online).length >= 2) {
      this.#deadline ??= Date.now() + 4000;
    } else this.#deadline = null;
  }

  /** Schedule a fresh deadline only after a real turn transition. */
  #advance(event: EngineAction, state = this.#game!): ErrorCode | undefined {
    const result = applyAction(state, event);
    if (!result.ok) return result.error;
    const game = result.value;
    this.#game = game;
    this.#winnerSeat = null;
    this.#config = game.config;
    this.#revision++;
    if (event.type !== "presence" || state.turn === event.seat) {
      this.#deadline =
        game.phase === "showdown"
          ? Date.now() + 3000
          : game.turn === null
            ? null
            : Date.now() + this.#seconds * 1000;
    }
    if (game.phase === "complete") {
      for (const p of game.players) {
        const member = this.#members.get(p.seat)!;
        member.stack = p.stack;
        if (member.retired) this.#members.delete(p.seat);
        else if (
          !p.stack &&
          (game.config.mode === "multiplayer" || p.seat === 0)
        ) {
          this.#pendingRebuys.add(p.seat);
        }
      }
      this.#betweenHands();
    }
  }

  /** Timed-out players check, fold to a price, or stand pat. */
  expire() {
    if (this.#deadline === null || Date.now() < this.#deadline) return;
    const game = this.#game!;
    if (game.phase === "complete") {
      if (this.#pendingRebuys.size) {
        for (const seat of this.#pendingRebuys)
          this.leave(this.#members.get(seat)!.viewer);
        return;
      }
      const error = this.#deal(this.#deck);
      if (error) throw new Error(`Invalid next hand: ${error}`);
      return;
    }
    const p = game.players.find((p) => p.seat === game.turn);
    const error = p
      ? this.#advance({
          type: "move",
          seat: p.seat,
          action:
            game.phase === "draw"
              ? { type: "draw", discardIndices: [] }
              : { type: p.streetBet < game.price ? "fold" : "check" },
        })
      : this.#advance({ type: "settle" });
    if (error) throw new Error(`Invalid timer transition: ${error}`);
  }

  /** Explicit allowlist. Never spread engine players, stock, deal data or session secrets. */
  view(viewer: Viewer): View {
    const g = this.#game;
    const config = this.#config;
    const players = new Map(g?.players.map((p) => [p.seat, p]));
    const seats = Array.from(this.#members, ([seat, member]): PlayerSeat => {
      const p = this.idle ? undefined : players.get(seat);
      return {
        ...waitingSeat(
          config,
          seat,
          config.mode === "cpu" && seat !== 0 ? "cpu" : "human",
        ),
        status: !member.online
          ? "away"
          : !p
            ? "waiting"
            : p.folded
              ? "folded"
              : p.stack
                ? "active"
                : "allIn",
        stack: p?.stack ?? member.stack,
        committed: p?.committed ?? 0,
        streetBet: p?.streetBet ?? 0,
        cardCount: p?.hand.length ?? 0,
      };
    });
    const own =
      viewer.seat === null || this.idle ? undefined : players.get(viewer.seat);
    const active = g?.players.filter((p) => !p.folded) ?? [];
    const amount = seats.reduce((sum, p) => sum + p.committed, 0);
    const rules = config.variant === "italiana" ? config.rules : null;
    const canRaise = !!(
      g &&
      own &&
      own.seat === g.turn &&
      g.phase !== "draw" &&
      own.streetBet + own.stack > g.price &&
      applyAction(g, {
        type: "move",
        seat: own.seat,
        action: { type: "allIn" },
      }).ok
    );
    return View.parse({
      snapshot: {
        tableId: this.id,
        config,
        revision: this.#revision,
        phase: g?.phase ?? "waiting",
        seats,
        viewerSeat: viewer.seat,
        actingSeat: g?.turn ?? null,
        dealerSeat: g && this.#members.has(g.dealer) ? g.dealer : null,
        board: g?.board ?? [],
        ownCards: own?.hand ?? [],
        pots: amount
          ? [{ amount, eligibleSeats: active.map((p) => p.seat) }]
          : [],
        revealed:
          g?.phase === "showdown"
            ? active.map((p) => ({ seat: p.seat, cards: p.hand }))
            : [],
      },
      host: this.host,
      seconds: this.#seconds,
      deadline: this.#deadline,
      winnerSeat: this.#winnerSeat,
      pendingRebuys: [...this.#pendingRebuys],
      price: g?.price ?? 0,
      minRaise: g?.minRaise ?? 0,
      canRaise,
      drawLimit:
        g?.phase === "draw" && rules
          ? Math.min(
              rules.maxDiscards,
              g.stock.length +
                (rules.drawPolicy === "capToStock" ? 0 : g.discards.length),
            )
          : 0,
      awards:
        g?.awards.map(({ amount, winners }) => ({ amount, winners })) ?? [],
    });
  }
}
