import assert from "node:assert/strict";
import test from "node:test";
import { quitGuard } from "../src/quit-guard.ts";

function fixture() {
  const tickets: string[] = [];
  const events: string[] = [];
  const guard = quitGuard(
    (id) => tickets.push(id),
    () => events.push("stop"),
    () => events.push("cancel"),
  );
  return { guard, tickets, events };
}
test("navigation retires the quit ticket and duplicate close events share one confirmation", () => {
  const { guard, tickets, events } = fixture();
  guard.ready(true);
  guard.begin(true);
  guard.ready(true);
  guard.begin(true);
  assert.equal(tickets.length, 1);
  guard.ready(false);
  guard.ready(true);
  guard.begin(true);
  guard.respond(tickets[0], true);
  guard.respond(tickets[1], "yes");
  assert.equal(guard.pending, true);
  guard.respond(tickets[1], false);
  guard.begin(true);
  guard.respond(tickets[2], true);
  guard.begin(true);
  guard.ready(false);
  assert.deepEqual(events, ["cancel", "cancel", "stop"]);
  guard.allowExit();
  guard.allowExit();
  assert.equal(guard.stopping, true);
  assert.equal(guard.exited, true);
});
test("an unexpected exit while confirming remains distinguishable from a requested shutdown", () => {
  const { guard, tickets, events } = fixture();
  guard.ready(true);
  guard.begin(true);
  guard.allowExit();
  guard.respond(tickets[0], true);
  guard.begin(false);
  assert.equal(guard.stopping, false);
  assert.deepEqual(events, []);
});
test("closing before renderer setup or after a crash bypasses confirmation", () => {
  for (const ready of [true, false]) {
    const { guard, events } = fixture();
    guard.ready(ready);
    guard.begin(!ready);
    assert.deepEqual(events, ["stop"]);
  }
});
