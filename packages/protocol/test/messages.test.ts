import { expect, test } from "vitest";
import { ClientMessage, decode } from "../src/index.ts";

test("rejects malformed, unversioned and actor-supplied requests", () => {
  const action = {
    v: 1,
    type: "command",
    tableId: "abc",
    seq: 1,
    expectedRevision: 1,
    command: { type: "action", action: { type: "check" } },
  };
  expect(decode(ClientMessage, JSON.stringify(action))).toEqual(action);
  expect(decode(ClientMessage, "{")).toBeNull();
  expect(ClientMessage.safeParse({ ...action, v: undefined }).success).toBe(
    false,
  );
  expect(ClientMessage.safeParse({ ...action, seat: 1 }).success).toBe(false);
});
