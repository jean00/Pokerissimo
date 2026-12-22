import { on, once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { WebSocket } from "ws";
import { expect, test, vi } from "vitest";
import { ServerMessage, type Command } from "@poker/protocol";
import { createLobby } from "../src/tables.ts";

/** Buffer frames before opening; welcome and snapshot may arrive together. */
async function connect(url: string, clients: WebSocket[]) {
  const socket = new WebSocket(url, { origin: "http://localhost:5173" });
  clients.push(socket);
  const frames = on(socket, "message");
  await once(socket, "open");
  return {
    socket,
    /** Consume exactly one validated server frame. */
    async read() {
      const frame = await frames.next();
      if (frame.done) throw new Error("Connection closed before response");
      return ServerMessage.parse(JSON.parse(frame.value[0].toString()));
    },
    /** Consume intervening updates through a given room version. */
    async view(revision: number) {
      for (;;) {
        const frame = await this.read();
        if (
          frame.type === "snapshot" &&
          frame.view.snapshot.revision >= revision
        )
          return frame.view;
      }
    },
    /** Join a two-seat table with an optional private resume token. */
    join(token?: string) {
      socket.send(
        JSON.stringify({
          v: 1,
          type: "join",
          variant: "holdem",
          maxPlayers: 2,
          token,
        }),
      );
    },
    /** Send a sequenced command without supplying seat or deck information. */
    send(seq: number, expectedRevision: number, command: Command) {
      socket.send(
        JSON.stringify({
          v: 1,
          type: "command",
          tableId: "holdem-2",
          seq,
          expectedRevision,
          command,
        }),
      );
    },
  };
}

test("a silent peer that stops answering pings is disconnected", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const server = createLobby(0);
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected TCP address");
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`, {
      origin: "http://localhost:5173",
      autoPong: false,
    });
    await once(socket, "open");
    const closed = once(socket, "close");
    vi.advanceTimersByTime(30000);
    await closed;
  } finally {
    for (const client of server.clients) client.terminate();
    server.close();
    await once(server, "close");
    vi.useRealTimers();
  }
});

test("real sockets: private projections, resume, replay, authorization, grace and spectators", async () => {
  const server = createLobby(0, 300);
  const clients: WebSocket[] = [];
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Expected TCP address");
    const url = `ws://127.0.0.1:${address.port}/ws`;
    const a = await connect(url, clients);
    const b = await connect(url, clients);
    const c = await connect(url, clients);
    a.socket.send("{");
    expect(await a.read()).toMatchObject({ code: "invalid_message" });
    a.join();
    const welcome = await a.read();
    if (welcome.type !== "welcome") throw new Error("No resume token");
    await a.view(1);
    b.join();
    expect((await b.view(2)).snapshot.viewerSeat).toBe(1);
    await a.view(2);
    c.join();
    expect((await c.view(2)).snapshot.viewerSeat).toBeNull();
    b.send(1, 2, { type: "start" });
    expect(await b.read()).toMatchObject({ error: "not_host" });
    a.send(1, 2, { type: "start" });
    expect(await a.read()).toEqual({ v: 1, type: "receipt", seq: 1 });
    const first = await a.view(3);
    const second = await b.view(3);
    const spectator = await c.view(3);
    expect(first.snapshot.ownCards).toHaveLength(2);
    expect(second.snapshot.ownCards).not.toEqual(first.snapshot.ownCards);
    expect(spectator.snapshot).toMatchObject({ ownCards: [], revealed: [] });
    expect(JSON.stringify(spectator)).not.toContain(welcome.token);
    expect(spectator.snapshot.seats.every((p) => !("hand" in p))).toBe(true);
    c.send(1, 3, { type: "action", action: { type: "call" } });
    expect(await c.read()).toMatchObject({ error: "not_seated" });
    b.send(2, 3, { type: "action", action: { type: "check" } });
    expect(await b.read()).toMatchObject({ error: "not_your_turn" });
    a.send(2, 3, { type: "action", action: { type: "raise", to: 11 } });
    expect(await a.read()).toMatchObject({ error: "illegal_bet" });
    const call = { type: "action", action: { type: "call" } } as const;
    a.send(3, 3, call);
    const receipt = await a.read();
    expect(receipt).toEqual({ v: 1, type: "receipt", seq: 3 });
    await a.view(4);
    a.socket.terminate();
    expect((await b.view(5)).snapshot.seats[0]?.status).toBe("away");
    const resumed = await connect(url, clients);
    resumed.join(welcome.token);
    expect(await resumed.read()).toMatchObject({ type: "welcome", lastSeq: 3 });
    const state = await resumed.view(6);
    expect(state.snapshot.ownCards).toEqual(first.snapshot.ownCards);
    resumed.send(3, 3, call);
    expect(await resumed.read()).toEqual(receipt);
    resumed.send(3, 6, { type: "action", action: { type: "fold" } });
    expect(await resumed.read()).toMatchObject({ code: "invalid_sequence" });
    resumed.send(4, 3, call);
    expect((await resumed.view(6)).snapshot.revision).toBe(6);
    expect(await resumed.read()).toMatchObject({ error: "stale_revision" });
    resumed.socket.terminate();
    await b.view(7);
    await delay(350);
    expect((await b.view(8)).host).toBe(1);
    const expired = await connect(url, clients);
    expired.join(welcome.token);
    expect(await expired.read()).toMatchObject({ code: "session_expired" });
    b.send(3, 8, { type: "action", action: { type: "raise", to: 20 } });
    expect((await b.view(9)).snapshot).toMatchObject({
      phase: "complete",
      revealed: [],
    });
    await c.view(9);
    c.send(2, 9, { type: "takeSeat" });
    expect((await c.view(10)).snapshot.viewerSeat).toBe(0);
  } finally {
    for (const socket of clients) socket.terminate();
    server.close();
    await once(server, "close");
  }
});
