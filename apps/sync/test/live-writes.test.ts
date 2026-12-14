import assert from "node:assert/strict";
import test from "node:test";
import { fixture, answer } from "./fixture.ts";
import { importDeck, imported } from "./import-fixture.ts";
import { editBacklog } from "./backlog-fixture.ts";
import { createRelayAdapter } from "../../../packages/sync-client/src/index.js";

const signal = () => AbortSignal.timeout(5000);

test("a second grade reaches the server before the first echo, even across a lost receipt and restart", async (t) => {
  const { mac, phone, config, configFor, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  const phoneOwner = connect(phone);
  const verify = editBacklog(author.db, 1400);
  while (author.status().pending) await author.step(false, signal());
  const [first, second, third] = phoneOwner.db
    .query("SELECT id FROM cards ORDER BY id")
    .map(([id]) => id);
  const sent: string[][] = [];
  let drop = false;
  const client = createRelayAdapter({
    ...configFor(phone),
    store: phoneOwner,
    async fetch(url, init) {
      const { packets } = JSON.parse(String(init?.body));
      const ids = packets.map((p: { id: string }) => p.id);
      if (ids.length) sent.push(ids);
      const response = await fetch(url, init);
      if (drop && ids.length) {
        drop = false;
        await response.arrayBuffer();
        throw Error("lost receipt");
      }
      return response;
    },
  });
  const at = Date.now() - 5000;
  answer(phoneOwner.db, first, "GOOD", at, 900);
  assert.equal((await client.step(false, signal())).cursor, 256);
  answer(phoneOwner.db, second, "EASY", at + 1000, 1200);
  const [one, two] = phoneOwner.pending().packets;
  const receipt = await client.step(false, signal());
  assert.equal(receipt.cursor, 512);
  assert.equal(receipt.pending, 2);
  await author.step(false, signal());
  assert.deepEqual(author.db.query("SELECT ease,time FROM revlog ORDER BY id"), [
    [3, 900],
    [4, 1200],
  ]);
  assert.deepEqual(sent, [[one.id], [two.id]]);
  // The server may have accepted this grade even when the phone never
  // sees the response. Restart from the original durable queue.
  answer(phoneOwner.db, third, "GOOD", at + 2000, 1500);
  drop = true;
  await assert.rejects(client.step(false, signal()), /lost receipt/);
  assert.equal(phoneOwner.status().pending, 3);
  phoneOwner.db.close();
  const reopened = connect(phone);
  for (let i = 0; i < 12 && reopened.status().pending; i++) await reopened.step(false, signal());
  await author.step(false, signal());
  assert.deepEqual(reopened.status(), { cursor: 1403, pending: 0, conflicts: 0 });
  assert.deepEqual(author.status(), reopened.status());
  assert.deepEqual(author.db.query("SELECT ease,time FROM revlog ORDER BY id"), [
    [3, 900],
    [4, 1200],
    [3, 1500],
  ]);
  verify(reopened.db);
  for (const table of ["cards", "revlog", "decks", "orbit_versions"]) {
    const sql = "SELECT * FROM " + table + " ORDER BY 1";
    assert.deepEqual(reopened.db.query(sql), author.db.query(sql), table);
  }
});

test("a partial import holds later grades until all fragments are stored in order", async (t) => {
  const { mac, phone, config, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  const owner = connect(phone);
  editBacklog(author.db, 800);
  while (author.status().pending) await author.step(false, signal());
  importDeck(owner.db, phone, 12);
  const [piece] = owner.pending().packets;
  const [[card]] = owner.db.query(
    "SELECT c.id FROM cards c JOIN notes n ON n.id=c.nid WHERE n.flds LIKE 'Planet %' ORDER BY c.id LIMIT 1",
  );
  answer(owner.db, card, "GOOD", Date.now(), 1000);
  assert.equal(owner.status().pending, 2);
  // A fragment's ID differs from the operation ID in the outbox.
  assert.deepEqual(owner.pendingAfter(piece.id, 256).packets, []);
  const [[logical]] = owner.db.query("SELECT id FROM orbit_outbox ORDER BY seq LIMIT 1");
  assert.deepEqual(owner.pendingAfter(String(logical), 256).packets, []);
  assert.deepEqual(owner.pendingAfter("0".repeat(24), 256).packets, []);
  for (let i = 0; i < 3; i++) {
    const page = await owner.step(false, signal());
    assert.equal(page.pending, 2);
    await author.step(false, signal());
    assert.deepEqual(author.status(), { cursor: 801, pending: 0, conflicts: 0 });
    assert.equal(imported(author.db), 0);
    assert.deepEqual(author.db.query("SELECT count(*) FROM revlog"), [[0]]);
  }
  for (let i = 0; i < 16 && owner.status().pending; i++) {
    await owner.step(false, signal());
    await author.step(false, signal());
  }
  assert.equal(owner.status().pending, 0);
  assert.deepEqual(author.status(), owner.status());
  assert.equal(author.status().conflicts, 0);
  assert.equal(imported(author.db), 12);
  assert.deepEqual(author.db.query("SELECT cid FROM revlog"), [[card]]);
});

test("a competing grade and its next learning step stay together when sent on separate pages", async (t) => {
  const { mac, phone, config, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  const owner = connect(phone);
  const [[cid]] = author.db.query("SELECT id FROM cards ORDER BY due");
  const at = Date.now() - 5000;
  editBacklog(author.db, 800);
  answer(author.db, cid, "EASY", at, 900);
  while (author.status().pending) await author.step(false, signal());

  answer(owner.db, cid, "AGAIN", at + 1000, 1200);
  await owner.step(false, signal());
  answer(owner.db, cid, "GOOD", at + 2000, 1500);
  await owner.step(false, signal());

  // The upload sees an early conflict response. The visible copy must
  // still show both local answers until ordered replay catches up.
  assert.deepEqual(owner.status(), { cursor: 512, pending: 2, conflicts: 0 });
  assert.deepEqual(owner.db.query("SELECT ease FROM revlog ORDER BY id"), [[1], [3]]);
  await author.step(false, signal());
  assert.equal(author.status().cursor, 803);
  for (let i = 0; i < 4 && owner.status().pending; i++) await owner.step(false, signal());
  for (const peer of [owner, author]) {
    assert.deepEqual(peer.db.query("SELECT ease,time FROM revlog"), [[4, 900]]);
    const conflicts = peer.inspect(null);
    assert.equal(conflicts.total, 1);
    assert.deepEqual(
      conflicts.entries[0].retainedReviews?.map((r) => r.rating),
      [1, 3],
    );
    assert(conflicts.entries[0].canRestore);
  }
  assert.deepEqual(owner.status(), author.status());
});
