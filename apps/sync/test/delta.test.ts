import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";
import { editBacklog } from "./backlog-fixture.ts";

test("the relay bounds negotiated batches, elides only exact submissions and retains full history", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac),
    b = connect(phone);
  const verify = editBacklog(a.db, 300);
  const packets = a.pending(256).packets;
  assert.equal(packets.length, 256);
  assert.throws(() => a.pending(257));
  const send = (batch: typeof packets, delta = true) =>
    fetch(config.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.token,
        ...(delta ? { "Orbit-Delta": "1" } : {}),
      },
      body: JSON.stringify({ protocol: 2, cursor: 0, packets: batch }),
    });
  assert.equal((await send(packets, false)).status, 400);
  assert.equal((await send([...packets, packets[0]])).status, 400);
  const initial = await (await send(packets)).json();
  assert.equal(initial.head, 256);
  assert.equal(initial.changes.length, 256);
  assert.equal(initial.delta, 1);
  for (const [index, packet] of packets.entries()) {
    assert.deepEqual(initial.changes[index], {
      id: packet.id,
      cursor: index + 1,
      echo: true,
      verdict: "accepted",
    });
  }
  const retry = await (await send([packets[1]])).json();
  assert.equal(retry.head, 256);
  assert.equal(retry.changes[0].body, packets[0].body);
  assert.deepEqual(retry.changes[1], initial.changes[1]);
  assert.equal((await send([{ ...packets[0], body: packets[1].body }])).status, 409);
  const legacy = await (await send([], false)).json();
  assert.equal(legacy.delta, undefined);
  assert.equal(legacy.changes.length, 64);
  assert.equal(legacy.changes[0].body, packets[0].body);
  // Lost response, then a small retry in a fresh session. The rest of
  // the page includes full bodies from the previous larger request.
  for (const peer of [a, b]) {
    assert.equal((await peer.step(false, AbortSignal.timeout(5000))).cursor, 256);
    assert.equal((await peer.step(false, AbortSignal.timeout(5000))).cursor, 300);
    assert.deepEqual(peer.status(), { cursor: 300, pending: 0, conflicts: 0 });
    verify(peer.db);
  }
});

test("a failed local write publishes earlier commits then retries at exactly the failure", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const a = connect(mac),
    b = connect(phone);
  const verify = editBacklog(a.db, 100);
  while (a.status().pending) await a.step(false, AbortSignal.timeout(5000));
  b.db.query(
    "CREATE TEMP TRIGGER stop_sync BEFORE UPDATE ON notes WHEN (SELECT cursor FROM orbit_stream)=70 BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  const step = () => b.step(false, AbortSignal.timeout(5000));
  const prefix = await step();
  assert.equal(prefix.cursor, 70);
  assert(prefix.changed && prefix.more && prefix.keys?.includes("collection"));
  await assert.rejects(step(), /disk full/);
  assert.equal(b.status().cursor, 70);
  b.db.query("DROP TRIGGER stop_sync");
  assert.equal((await step()).cursor, 100);
  verify(b.db);
});
