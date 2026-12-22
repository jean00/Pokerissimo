import { createLobby } from "./tables.ts";

const server = createLobby(8787);
server.on("listening", () =>
  console.log("Pokerissimo listening on ws://127.0.0.1:8787/ws"),
);

/** Release sockets before exiting a development session. */
function shutdown() {
  for (const client of server.clients) client.terminate();
  server.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
