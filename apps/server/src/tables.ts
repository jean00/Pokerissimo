import { WebSocket, WebSocketServer } from "ws";
import { cryptoRng, lobbyConfig } from "@poker/engine";
import {
  ClientMessage,
  decode,
  TableSession,
  type Receipt,
  type Request,
  type ServerMessage,
  type Viewer,
} from "@poker/protocol";

interface Peer {
  token: string;
  viewer: Viewer;
  socket: WebSocket | null;
  expiry?: NodeJS.Timeout;
  last?: { request: Request; receipt: Receipt };
}
interface Room {
  session: TableSession;
  peers: Map<string, Peer>;
  timer: NodeJS.Timeout | undefined;
}

/** Bound outbound buffering for slow connections. */
function send(socket: WebSocket, message: ServerMessage) {
  if (socket.readyState !== WebSocket.OPEN) return;
  if (socket.bufferedAmount > 65536)
    return socket.close(1013, "Client too slow");
  socket.send(JSON.stringify(message));
}

/** Keep one timer per room, using an absolute deadline independent of traffic. */
function publish(room: Room) {
  clearTimeout(room.timer);
  const { session } = room;
  for (const { socket, viewer } of room.peers.values()) {
    if (socket)
      send(socket, { v: 1, type: "snapshot", view: session.view(viewer) });
  }
  if (session.deadline !== null) {
    room.timer = setTimeout(
      () => {
        session.expire();
        publish(room);
      },
      Math.max(0, session.deadline - Date.now()),
    );
  }
}

/** One in-flight command per session. Replay its exact result before checking revision. */
function execute(room: Room, peer: Peer, request: Request) {
  const { session } = room;
  const { seq, command, expectedRevision } = request;
  if (
    peer.last &&
    JSON.stringify(peer.last.request) === JSON.stringify(request)
  ) {
    return send(peer.socket!, peer.last.receipt);
  }
  if (
    seq !== (peer.last?.request.seq ?? 0) + 1 ||
    request.tableId !== session.id
  ) {
    return send(peer.socket!, {
      v: 1,
      type: "error",
      code: "invalid_sequence",
    });
  }
  const error =
    expectedRevision === session.revision
      ? session.command(peer.viewer, command)
      : "stale_revision";
  const receipt: Receipt = { v: 1, type: "receipt", seq, error };
  peer.last = { request, receipt };
  if (error === "stale_revision") {
    send(peer.socket!, {
      v: 1,
      type: "snapshot",
      view: session.view(peer.viewer),
    });
  }
  send(peer.socket!, receipt);
  if (!error) publish(room);
}

/** Single-process table authority. Tokens are private, ephemeral and scoped to a room. */
export function createLobby(port: number, graceMs = 30_000) {
  const rooms = new Map<string, Room>();
  const server = new WebSocketServer({
    port,
    host: "127.0.0.1",
    path: "/ws",
    maxPayload: 4096,
    perMessageDeflate: false,
    verifyClient: ({ origin }: { origin: string }) =>
      origin === "http://localhost:5173" || origin === "http://127.0.0.1:5173",
  });
  // Detect half-open connections even when a browser cannot send a close frame.
  const awaitingPong = new WeakSet<WebSocket>();
  const heartbeat = setInterval(() => {
    for (const socket of server.clients) {
      if (awaitingPong.has(socket)) socket.terminate();
      else if (socket.readyState === WebSocket.OPEN) {
        awaitingPong.add(socket);
        socket.ping();
      }
    }
  }, 15_000);
  server.on("connection", (socket) => {
    socket.on("pong", () => awaitingPong.delete(socket));
    let binding: { room: Room; peer: Peer } | undefined;
    const handshake = setTimeout(
      () => socket.close(1008, "Join required"),
      10_000,
    );
    /** Revoke the token before allowing this seat to be reassigned. */
    function remove(room: Room, peer: Peer) {
      room.peers.delete(peer.token);
      const seated = peer.viewer.seat !== null;
      room.session.leave(peer.viewer);
      if (!room.peers.size) {
        clearTimeout(room.timer);
        rooms.delete(room.session.id);
      } else if (seated) publish(room);
    }
    socket.on("error", (error) =>
      console.warn("Table connection error:", error.message),
    );
    socket.on("message", (raw, binary) => {
      if (socket.readyState !== WebSocket.OPEN) return;
      const message = binary ? null : decode(ClientMessage, raw.toString());
      if (!message)
        return send(socket, { v: 1, type: "error", code: "invalid_message" });
      if (message.type !== "join") {
        if (!binding)
          return send(socket, { v: 1, type: "error", code: "not_seated" });
        if (message.type === "command")
          return execute(binding.room, binding.peer, message);
        remove(binding.room, binding.peer);
        binding = undefined;
        return socket.close(1000);
      }
      if (binding)
        return send(socket, { v: 1, type: "error", code: "already_joined" });
      const { variant, maxPlayers, token } = message;
      const id = `${variant}-${maxPlayers}`;
      const room: Room = rooms.get(id) ?? {
        session: new TableSession(
          lobbyConfig("multiplayer", variant, maxPlayers),
          cryptoRng(globalThis.crypto),
        ),
        peers: new Map(),
        timer: undefined,
      };
      let peer: Peer;
      if (token) {
        const existing = room.peers.get(token);
        if (!existing || existing.socket)
          return send(socket, { v: 1, type: "error", code: "session_expired" });
        peer = existing;
        clearTimeout(peer.expiry);
        peer.socket = socket;
        room.session.connected(peer.viewer, true);
      } else {
        peer = {
          viewer: room.session.join(),
          socket,
          token: crypto.randomUUID(),
        };
        room.peers.set(peer.token, peer);
        rooms.set(id, room);
      }
      clearTimeout(handshake);
      binding = { room, peer };
      send(socket, {
        v: 1,
        type: "welcome",
        token: peer.token,
        lastSeq: peer.last?.request.seq ?? 0,
      });
      if (peer.viewer.seat === null)
        send(socket, {
          v: 1,
          type: "snapshot",
          view: room.session.view(peer.viewer),
        });
      else publish(room);
    });
    socket.on("close", () => {
      clearTimeout(handshake);
      if (!binding) return;
      const { room, peer } = binding;
      peer.socket = null;
      room.session.connected(peer.viewer, false);
      peer.expiry = setTimeout(() => remove(room, peer), graceMs);
      if (peer.viewer.seat !== null) publish(room);
    });
  });
  server.on("close", () => {
    clearInterval(heartbeat);
    for (const room of rooms.values()) {
      clearTimeout(room.timer);
      for (const peer of room.peers.values()) clearTimeout(peer.expiry);
    }
    rooms.clear();
  });
  return server;
}
