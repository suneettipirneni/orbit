import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { fixture, grade, startRelay } from "./fixture.ts";
import { importDeck, imported } from "./import-fixture.ts";
import { step } from "./deck-fixture.ts";
import { editBacklog } from "./backlog-fixture.ts";
import { createRelayAdapter } from "../../../packages/sync-client/src/index.ts";

test("a shorter or rewritten log rejects offline grades before appending, even with the same last ID", async (t) => {
  const { mac, phone, config, connect, cleanup, relay } = fixture(t);
  // The operator saved an empty backup. Both servers recognize this device.
  // Reproduce a bad restore without modifying either running database.
  const backup = join(relay, "..", "earlier");
  cpSync(relay, backup, { recursive: true });
  const original = await startRelay(cleanup, relay);
  const restored = await startRelay(cleanup, backup);
  config.url = original.url;
  const author = connect(mac);
  const [[one], [two]] = author.db.query("SELECT id FROM cards ORDER BY id");
  author.db.invoke("SetFlag", { cardIds: [one], flag: 2 });
  author.db.invoke("SetFlag", { cardIds: [two], flag: 3 });
  const [first, last] = author.pending().packets;
  assert.equal((await step(author)).cursor, 2);
  const reader = connect(phone);
  assert.equal((await step(reader)).cursor, 2);
  const initial = Buffer.alloc(32);
  const digest = [first, last].reduce(
    (prior, row) => createHash("sha256").update(prior).update(row.id).digest(),
    initial as Buffer,
  );
  assert.equal(reader.pending().checkpoint, digest.toString("hex"));
  grade(reader.db, "easy");
  const saved = reader.pending();
  reader.db.close();

  config.url = restored.url;
  const offline = connect(phone);
  const submit = (packets: typeof saved.packets, checkpoint?: string) =>
    fetch(config.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + config.token },
      body: JSON.stringify({ protocol: 3, cursor: 0, checkpoint, packets }),
      signal: AbortSignal.timeout(5000),
    });
  assert.equal((await submit(saved.packets, "bad")).status, 400);
  assert.equal((await submit(saved.packets, "a".repeat(64))).status, 412);
  assert.equal((await step(offline)).historyMismatch, true);
  assert.equal((await (await submit([])).json()).head, 0);

  // Same cursor and same final operation, but a different edit before it.
  author.db.invoke("SetFlag", { cardIds: [one], flag: 4 });
  const [other] = author.pending().packets;
  assert.equal((await submit([other, last])).status, 200);
  assert.equal((await step(offline)).historyMismatch, true);
  assert.deepEqual(offline.pending(), saved);
  const fork = await (await submit([])).json();
  assert.equal(fork.head, 2);
  assert.equal(fork.changes[1].id, last.id);
  assert.deepEqual(offline.db.query("SELECT ease FROM revlog"), [[4]]);
  offline.db.close();

  config.url = original.url;
  const recovered = connect(phone);
  assert.equal((await step(recovered)).pending, 0);
  await step(author);
  assert.deepEqual(author.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.equal((await step(recovered)).historyMismatch, undefined);
  assert.equal(recovered.pending().checkpoint, author.pending().checkpoint);
});

test("a paired collection and relay rebuild checkpoints from older receipts including final fragments", async (t) => {
  const { mac, phone, config, connect, relay, startRelay } = fixture(t);
  const original = await startRelay();
  config.url = original.url;
  const a = connect(mac);
  importDeck(a.db, mac, 24);
  for (let n = 0; n < 15 && a.status().pending; n++) await step(a);
  assert.equal(a.status().pending, 0);
  const before = a.pending();
  assert(before.cursor > 1);
  assert.equal(a.db.query("SELECT count(*) FROM orbit_received")[0][0], before.cursor + 1);
  a.db.close();
  await original.close();

  // Simulate upgrading both databases from the previous release.
  for (const [path, table] of [
    [join(relay, "stream.sqlite"), "checkpoints"],
    [join(mac, "collection.anki2"), "orbit_checkpoint"],
  ]) {
    const db = new DatabaseSync(path);
    try {
      db.exec("DROP TABLE " + table);
    } finally {
      db.close();
    }
  }
  config.url = (await startRelay()).url;
  const upgraded = connect(mac);
  assert.deepEqual(upgraded.pending(), before);
  assert.equal((await step(upgraded)).historyMismatch, undefined);
  grade(upgraded.db, "good");
  assert.equal((await step(upgraded)).pending, 0);
  const peer = connect(phone);
  for (let n = 0; n < 15 && peer.status().cursor < upgraded.status().cursor; n++) await step(peer);
  assert.equal(imported(peer.db), 24);
  assert.deepEqual(peer.pending(), upgraded.pending());
});

test("a restore behind a receipt cannot accept the next batch out of order", async (t) => {
  const { mac, phone, config, connect, cleanup, relay } = fixture(t);
  const earlier = join(relay, "..", "alternate");
  cpSync(relay, earlier, { recursive: true });
  config.url = (await startRelay(cleanup, relay)).url;
  const a = connect(mac),
    b = connect(phone);
  editBacklog(a.db, 260);
  const backlog = a.pending(256).packets;
  while (a.status().pending) await step(a);
  // A second relay contains the exact prefix the phone will save. It
  // never saw the last four edits or the phone's first upload.
  const backup = await startRelay(cleanup, earlier);
  const submit = (packets: typeof backlog) =>
    fetch(backup.url, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.token,
        "Content-Type": "application/json",
        "Orbit-Delta": "1",
      },
      body: JSON.stringify({ protocol: 6, cursor: 0, packets }),
    });
  assert.equal((await submit(backlog)).status, 200);
  let target = config.url;
  const client = createRelayAdapter({
    url: config.url,
    token: config.token,
    store: b,
    readAhead: false,
    fetch: async (_, init) => fetch(target, init),
  });
  const sync = () => client.step(false, AbortSignal.timeout(5000));
  grade(b.db, "good");
  assert.equal((await sync()).cursor, 256);
  grade(b.db, "easy");
  const pending = b.pending();
  assert.equal(pending.packets.length, 2);
  target = backup.url;
  assert.equal((await sync()).historyMismatch, true);
  assert.equal((await (await submit([])).json()).head, 256);
  assert.deepEqual(b.pending(), pending);
  target = config.url;
  assert.equal((await sync()).pending, 0);
  assert.deepEqual(b.db.query("SELECT ease FROM revlog ORDER BY id"), [[3], [4]]);
});
