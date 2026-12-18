import assert from "node:assert/strict";
import test from "node:test";
import { importDeck, imported, staged } from "./import-fixture.ts";
import { fixture, grade } from "./fixture.ts";

test("an import beyond the HTTP limit survives a lost receipt, two restarts and a later grade", async (t) => {
  const { mac, phone, config, startRelay, connect } = fixture(t);
  const server = await startRelay();
  config.url = server.url;
  let a = connect(mac);
  let b = connect(phone);
  // The version metadata alone exceeds one packet. Losing the receipt
  // also exercises recovery of the server's incomplete write set.
  const count = 1200;
  importDeck(a.db, mac, count, 210);
  assert(Number(a.db.query("SELECT count(*) FROM orbit_proposals")[0][0]) * 56 > 240 * 1024);
  assert.equal(a.status().pending, 1);
  // The command has one logical ID. Every fragment travels under a
  // different wire ID. Even a durable acknowledgement of part one
  // cannot tell the importer that its entire deck was delivered.
  const operationId = String(a.db.query("SELECT id FROM orbit_outbox")[0][0]);
  const queued = { state: "pending", operationId };
  assert.deepEqual(a.uploadStatus(operationId), queued);
  assert(Number(a.db.query("SELECT octet_length(body) FROM orbit_outbox")[0][0]) > 8 * 1024 * 1024);
  const step = (peer: typeof a) => peer.step(false, AbortSignal.timeout(5000));

  // Lose the receipt after the server commits. The receiver can restart
  // without publishing a partial deck or advancing past unverified data.
  const lost = await a.exchange(AbortSignal.timeout(5000));
  assert.equal(lost.head, 1);
  assert.deepEqual(a.uploadStatus(operationId), queued);
  assert.equal((await step(b)).changed, false);
  assert.equal(staged(b.db), 1);
  assert.equal(imported(b.db), 0);
  await server.close();
  a.db.close();
  b.db.close();
  await startRelay(Number(new URL(server.url).port));
  a = connect(mac);
  b = connect(phone);
  assert.deepEqual(a.pending(), lost.page);
  assert.equal((await step(a)).cursor, 1);
  assert.deepEqual(a.uploadStatus(operationId), queued);
  assert.equal(staged(b.db), 1);
  grade(a.db, "easy");
  assert.equal(a.status().pending, 2);
  assert.deepEqual(a.db.query("SELECT ease FROM revlog"), [[4]]);

  // An unrelated change from the receiver can interleave with fragments.
  const [[nid]] = b.db.query("SELECT min(id) FROM notes");
  const edit = b.db.invoke<{ fields: string[] }>("GetNote", { nid });
  edit.fields[1] = "Edited during upload";
  b.db.invoke("UpdateNotes", { notes: [edit] });
  await step(b);
  for (let page = 0; page < 80 && a.status().pending; page++) {
    if (!imported(b.db)) assert.deepEqual(a.uploadStatus(operationId), queued);
    if (page === 6) {
      const next = a.pending();
      a.db.close();
      b.db.close();
      a = connect(mac);
      b = connect(phone);
      assert.deepEqual(a.pending(), next);
    }
    const pending = a.pending();
    assert(JSON.stringify(pending).length < 256 * 1024);
    await step(a);
    const result = await step(b);
    assert.equal(result.conflicts, 0);
    assert([0, count].includes(Number(imported(b.db))));
    if (!imported(b.db)) assert.equal(result.changed, false);
  }
  for (const peer of [a, b]) {
    assert.equal(peer.status().pending, 0);
    assert.equal(peer.status().conflicts, 0);
    assert.equal(staged(peer.db), 0);
    assert.equal(imported(peer.db), count);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    assert.equal(
      peer.db.query("SELECT count(*) FROM notes WHERE flds LIKE '%Edited during upload'")[0][0],
      1,
    );
  }
  const receipt = a.uploadStatus(operationId);
  assert.equal(receipt.state, "recorded");
  assert(receipt.cursor > 1);
  assert.deepEqual(receipt, b.uploadStatus(operationId));
  assert.deepEqual(a.status(), b.status());
  for (const table of ["cards", "decks", "notes", "revlog"]) {
    const sql = "SELECT * FROM " + table + " ORDER BY id";
    assert.deepEqual(a.db.query(sql), b.db.query(sql));
  }
});

test("damaged or reordered parts and failed final apply leave the cursor recoverable", async (t) => {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac);
  const b = connect(phone);
  importDeck(a.db, mac, 24);
  // Send the whole encrypted import directly to exercise the worker
  // that verifies the assembled bytes. The fragment check below runs
  // on the collection thread, before an import can reach that worker.
  const [[id, body]] = a.db.query("SELECT id,body FROM orbit_outbox ORDER BY seq LIMIT 1");
  const corrupt = String(body).slice(0, -1) + (String(body).endsWith("0") ? "1" : "0");
  await assert.rejects(
    b.applyCooperatively(1, { id: String(id), body: corrupt, verdict: "accepted" }),
    /Unable to verify/,
  );
  assert.equal(b.status().cursor, 0);
  const packets: ReturnType<typeof a.pending>["packets"] = [];
  while (a.status().pending) {
    const [part] = a.pending().packets;
    packets.push(part);
    assert(packets.length < 10);
    a.apply(packets.length, {
      ...part,
      verdict: part.body.length === 240 * 1024 + 136 ? "staged" : "accepted",
    });
  }
  assert(packets.length >= 3);
  const first = packets[0];
  assert.throws(() => b.apply(1, packets[1]));
  assert.throws(() => b.apply(1, { ...first, id: packets[1].id }));
  const damaged =
    first.body.slice(0, 120) + (first.body[120] === "0" ? "1" : "0") + first.body.slice(121);
  assert.throws(() => b.apply(1, { ...first, body: damaged }));
  await assert.rejects(
    b.applyCooperatively(1, { ...first, body: damaged, verdict: "staged" }),
    /Unable to verify/,
  );
  assert.equal(staged(b.db), 0);
  assert.equal(b.status().cursor, 0);
  for (const [i, part] of packets.slice(0, -1).entries()) {
    assert.deepEqual(b.apply(i + 1, { ...part, verdict: "staged" }).changed, []);
    assert.deepEqual(b.apply(i + 1, { ...part, verdict: "staged" }).changed, []);
  }
  b.db.query(
    "CREATE TEMP TRIGGER disk_full BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  const last = packets.at(-1)!;
  await assert.rejects(
    b.applyCooperatively(packets.length, { ...last, verdict: "accepted" }),
    /disk full/,
  );
  assert.deepEqual(b.db.query("SELECT count(*) FROM orbit_versions"), [[0]]);
  assert.equal(imported(b.db), 0);
  assert.equal(b.status().cursor, packets.length - 1);
  assert.equal(staged(b.db), packets.length - 1);
  b.db.query("DROP TRIGGER disk_full");
  assert(
    (await b.applyCooperatively(packets.length, { ...last, verdict: "accepted" })).changed.length,
  );
  assert.equal(imported(b.db), 24);
  assert.equal(staged(b.db), 0);
});

test("a previously uploaded whole packet supersedes its redundant first fragment after upgrade", (t) => {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac);
  const b = connect(phone);
  importDeck(a.db, mac, 24);
  const [[id, body]] = a.db.query("SELECT id,body FROM orbit_outbox ORDER BY seq LIMIT 1");
  const [part] = a.pending().packets;
  // The old client lost the response before installing the new build.
  // Its retry submitted part zero before it could see the whole echo.
  for (const peer of [a, b]) {
    peer.apply(1, { id: String(id), body: String(body), verdict: "accepted" });
    assert.deepEqual(peer.apply(2, { ...part, verdict: "staged" }).changed, []);
    assert.equal(staged(peer.db), 0);
    assert.equal(imported(peer.db), 24);
    assert.deepEqual(peer.status(), { cursor: 2, pending: 0, conflicts: 0 });
  }
});
