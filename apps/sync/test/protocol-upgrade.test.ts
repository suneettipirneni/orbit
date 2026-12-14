import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fixture, grade } from "./fixture.ts";
import { checkReplicas, step } from "./deck-fixture.ts";

async function setup(t: TestContext) {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  const server = await startRelay();
  config.url = server.url;
  const a = connect(mac),
    b = connect(phone);
  const request = (protocol: number, packets: unknown[] = [], cursor = 0, wait = false) =>
    fetch(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.token },
      body: JSON.stringify({ protocol, cursor, packets, wait }),
      signal: AbortSignal.timeout(5000),
    });
  return {
    a,
    b,
    request,
    async restart() {
      await server.close();
      await startRelay(Number(new URL(config.url).port));
    },
  };
}

async function incompatible(response: Response) {
  assert.equal(response.status, 426);
  assert.equal(response.headers.get("Orbit-Protocol"), "3");
  assert.equal(await response.text(), "");
}

test("the first modern write stops old idle reads and uploads through a relay restart", async (t) => {
  const { a, b, request, restart } = await setup(t);
  grade(b.db, "good");
  grade(a.db, "easy");
  const saved = b.pending();
  await incompatible(await request(4, saved.packets));
  assert.equal((await request(3)).status, 200);
  const idle = request(2, [], 0, true);
  await delay(50);
  await step(a);
  await incompatible(await idle);
  await incompatible(await request(2, saved.packets));
  assert.equal((await (await request(3)).json()).head, 1);
  await restart();
  await incompatible(await request(2, [], 1, true));
  await incompatible(await request(2, saved.packets));
  assert.deepEqual(b.pending(), saved);
  // The upgraded phone uploads the same durable grade. Only now does
  // the relay arbitrate the competing turn.
  await checkReplicas([a, b], 1);
  assert.equal(b.status().cursor, 2);
  assert.deepEqual(b.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.equal(b.inspect(null).entries[0].retained?.rating, 3);
});

test("a duplicate retry, poll or rolled-back batch cannot strand an older writer", async (t) => {
  const { a, b, request, restart } = await setup(t);
  const [[cid], [other]] = a.db.query("SELECT id FROM cards ORDER BY id");
  a.db.invoke("SetFlag", { cardIds: [cid], flag: 3 });
  b.db.invoke("SetFlag", { cardIds: [other], flag: 2 });
  const first = a.pending().packets,
    second = b.pending().packets;
  assert.equal((await request(2, first)).status, 200);
  assert.equal((await request(3, first)).status, 200);
  const malformed = { id: "1".repeat(24), body: "b".repeat(32) };
  assert.equal((await request(3, [...second, malformed])).status, 400);
  await restart();
  assert.equal((await (await request(2)).json()).head, 1);
  assert.equal((await request(2, second)).status, 200);
  await checkReplicas([a, b], 0);
  assert.equal((await request(2)).status, 200);
  grade(a.db, "good");
  await checkReplicas([a, b], 0);
  await incompatible(await request(2));
});
