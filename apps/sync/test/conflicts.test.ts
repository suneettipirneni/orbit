import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../../../packages/sync-client/src/index.ts";
import { fixture, grade } from "./fixture.ts";
import type { CoreCollection } from "../../../packages/anki-core/src/index.ts";

function edit(db: CoreCollection, title: string) {
  const [[nid]] = db.query("SELECT min(id) FROM notes");
  const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = title;
  db.invoke("UpdateNotes", { notes: [note] });
}
function comparison(t: TestContext, kind: "review" | "note") {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac),
    b = connect(phone);
  if (kind === "review") {
    grade(a.db, "easy");
    grade(b.db, "good");
  } else {
    edit(a.db, "Mac <b>change</b>");
    edit(b.db, "Phone <img src=x onerror=bad()>");
  }
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const peer of [a, b])
    packets.forEach((packet, i) =>
      peer.apply(i + 1, { ...packet, verdict: i ? "conflict" : "accepted" }),
    );
  const [entry] = a.inspect(null).entries;
  assert.equal(entry.kind, kind);
  assert(entry.canRestore);
  assert.deepEqual(b.inspect(null).entries, [entry]);
  return { a, b, mac, phone, connect, entry };
}

test("a conflict restore checks the displayed question in its commit receipt", (t) => {
  const { a, entry } = comparison(t, "note");
  const [[card]] = a.db.query("SELECT id FROM cards WHERE nid=(SELECT min(id) FROM notes) LIMIT 1");
  const { watch } = a.db.invoke<{ watch: unknown }>("OrbitSync", {
    action: "watchReview",
    cardId: String(card),
  });
  const receipt = a.db.invoke<{ turnInvalidated: boolean }>("OrbitSync", {
    action: "resolveConflict",
    id: entry.id,
    version: entry.version,
    choice: "restore",
    watch,
  });
  assert.equal(receipt.turnInvalidated, true);
  assert.equal(a.status().conflicts, 0);
});

test("recovering a competing grade replaces exactly one schedule and survives an offline restart", (t) => {
  const { a, b, mac, connect, entry } = comparison(t, "review");
  assert.equal(entry.current?.rating, 4);
  assert.equal(entry.retained?.rating, 3);
  const receipt = a.resolve({ ...entry, choice: "restore" });
  assert.equal(receipt.cursor, 2);
  assert.equal(receipt.remaining, 0);
  assert.equal(a.status().pending, 1);
  const [packet] = a.pending().packets;
  a.db.close();
  const reopened = connect(mac);
  assert.deepEqual(reopened.pending().packets, [packet]);
  for (const peer of [reopened, b]) {
    peer.apply(3, { ...packet, verdict: "accepted" });
    peer.apply(3, { ...packet, verdict: "accepted" });
    assert.deepEqual(peer.db.query("SELECT ease,time FROM revlog"), [[3, 1200]]);
    assert.deepEqual(peer.db.query("SELECT reps,type FROM cards WHERE reps>0"), [[1, 1]]);
    assert.deepEqual(peer.status(), { cursor: 3, pending: 0, conflicts: 0 });
    assert.equal(peer.inspect(null).total, 0);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_conflicts"), [[1]]);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM orbit_decisions"), [[1]]);
  }
  for (const table of ["cards", "revlog", "decks"]) {
    const sql = "SELECT * FROM " + table + " ORDER BY id";
    assert.deepEqual(reopened.db.query(sql), b.db.query(sql));
  }
});

test("a grade restoration acknowledged before the bridge returns stays uploaded", async (t) => {
  const { a, b, entry } = comparison(t, "review");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const client = createSyncClient({
    conflicts: {
      inspect: async (before) => a.inspect(before),
      async resolve(input) {
        const receipt = a.resolve(input);
        // Let the scheduled exchange deliver the ordered echo while
        // the caller is still waiting for the native command to return.
        t.mock.timers.tick(0);
        await setImmediate();
        assert.equal(client.getSnapshot().cursor, 3);
        return receipt;
      },
    },
  });
  t.after(() => client.dispose());
  client.connect({
    local: async () => a.status(),
    async step() {
      const [packet] = a.pending().packets;
      for (const peer of [a, b]) peer.apply(3, { ...packet, verdict: "accepted" });
      return { ...a.status(), more: false, changed: true };
    },
  });
  await setImmediate();
  const receipt = await client.conflicts.resolve({ ...entry, choice: "restore" });
  assert.equal(receipt.cursor, 2);
  assert.equal(receipt.pending, 1);
  assert.equal(client.getSnapshot().pending, 0);
  assert.equal(client.getSnapshot().cursor, 3);
  assert.deepEqual(a.status(), b.status());
});

test("a stale comparison and a failed journal write leave both versions available", (t) => {
  const { a, b, entry } = comparison(t, "note");
  assert.equal(entry.fields[0].current, "Mac <b>change</b>");
  assert.equal(entry.fields[0].retained, "Phone <img src=x onerror=bad()>");
  edit(a.db, "Newer");
  assert.throws(() => a.resolve({ ...entry, choice: "restore" }));
  assert.equal(a.status().conflicts, 1);
  b.db.query(
    "CREATE TEMP TRIGGER fail_decision BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'full disk'); END",
  );
  assert.throws(() => b.resolve({ ...entry, choice: "restore" }));
  assert.deepEqual(b.inspect(null).entries, [entry]);
  assert.equal(b.status().pending, 0);
});

test("simultaneous keep and restore converge in relay order without recursive conflicts", (t) => {
  const { a, b, entry } = comparison(t, "note");
  a.resolve({ ...entry, choice: "keep" });
  b.resolve({ ...entry, choice: "restore" });
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const peer of [a, b]) {
    packets.forEach((packet, i) =>
      peer.apply(i + 3, { ...packet, verdict: i ? "conflict" : "accepted" }),
    );
    assert.deepEqual(peer.status(), { pending: 0, conflicts: 0, cursor: 4 });
    assert.equal(
      peer.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1")[0][0],
      "Mac <b>change</b>\x1fThe Sun",
    );
    assert.throws(() => peer.resolve({ ...entry, choice: "restore" }));
  }
});

test("an unseen newer edit wins over a stale offline restore, leaving the conflict open", (t) => {
  const { a, b, entry } = comparison(t, "note");
  edit(a.db, "Later revision");
  b.resolve({ ...entry, choice: "restore" });
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const peer of [a, b]) {
    packets.forEach((packet, i) =>
      peer.apply(i + 3, { ...packet, verdict: i ? "conflict" : "accepted" }),
    );
    assert.deepEqual(peer.status(), { pending: 0, conflicts: 1, cursor: 4 });
    const [current] = peer.inspect(null).entries;
    assert.equal(current.fields[0].current, "Later revision");
    assert.equal(current.id, entry.id);
    assert.notEqual(current.version, entry.version);
  }
});

test("a subsequent answer prevents replacing the grade it depended on", (t) => {
  const { a: original, mac, connect, entry } = comparison(t, "review");
  // Reopen as a new scheduler session before requesting the next states.
  original.db.close();
  const a = connect(mac);
  const states = a.db.invoke<{ current: object; good: object }>("GetSchedulingStates", {
    cid: entry.subject,
  });
  a.db.invoke("AnswerCard", {
    cardId: entry.subject,
    currentState: states.current,
    newState: states.good,
    rating: "GOOD",
    answeredAtMillis: String(Date.now() + 1000),
    millisecondsTaken: 3200,
  });
  const live = a.inspect(null).entries[0];
  assert(!live.canRestore);
  assert.throws(() => a.resolve({ ...entry, choice: "restore" }));
  assert.throws(() => a.resolve({ ...live, choice: "restore" }));
  assert.equal(a.db.query("SELECT count(*) FROM revlog")[0][0], 2);
});

test("restoring a note preserves literal markup, sort fields and checksums on every peer", (t) => {
  const { a, b, entry } = comparison(t, "note");
  const decision = a.resolve({ ...entry, choice: "restore" });
  assert.equal(decision.pending, 1);
  const [packet] = a.pending().packets;
  for (const peer of [a, b]) {
    peer.apply(3, { ...packet, verdict: "accepted" });
    assert.equal(
      peer.db.query("SELECT flds FROM notes ORDER BY id LIMIT 1")[0][0],
      "Phone <img src=x onerror=bad()>\x1fThe Sun",
    );
    assert.equal(peer.status().conflicts, 0);
  }
  const sql = "SELECT flds,sfld,csum FROM notes ORDER BY id";
  assert.deepEqual(a.db.query(sql), b.db.query(sql));
});

test("a long offline edit chain can be paged while newer entries are resolved", (t) => {
  const { mac, phone, connect } = fixture(t);
  const a = connect(mac);
  const b = connect(phone);
  edit(a.db, "Mac");
  for (let i = 1; i <= 13; i++) edit(b.db, "Offline revision " + i);
  const packets = [...a.pending().packets, ...b.pending().packets];
  for (const peer of [a, b])
    packets.forEach((packet, i) =>
      peer.apply(i + 1, { ...packet, verdict: i ? "conflict" : "accepted" }),
    );
  const first = a.inspect(null);
  assert.equal(first.total, 13);
  assert.equal(first.entries.length, 10);
  assert.equal(first.next, 5);
  a.resolve({ ...first.entries[0], choice: "keep" });
  const older = a.inspect(first.next);
  assert.equal(older.total, 12);
  assert.deepEqual(
    older.entries.map((entry) => entry.cursor),
    [4, 3, 2],
  );
  assert.equal(older.next, null);
  assert.equal(a.inspect(null).entries[0].cursor, 13);
  const [packet] = a.pending().packets;
  b.apply(packets.length + 1, { ...packet, verdict: "accepted" });
  assert.deepEqual(b.inspect(null), a.inspect(null));
});

test("card history finds a grade behind ten newer edits without counting it twice", (t) => {
  const { a, b, mac, connect, entry } = comparison(t, "review");
  const cid = Number(entry.subject);
  const [[other]] = a.db.query("SELECT id FROM cards WHERE id<>? LIMIT 1", [cid]);
  for (let i = 0; i < 11; i++) edit(b.db, "Unrelated note revision " + i);
  for (const [i, packet] of b.pending().packets.entries()) {
    a.apply(i + 3, { ...packet, verdict: "conflict" });
  }
  assert.equal(a.inspect(null).total, 12);
  assert(a.inspect(null).entries.every((row) => row.kind === "note"));
  const plan = a.db.query(
    "EXPLAIN QUERY PLAN SELECT cursor,id,body FROM orbit_open_reviews WHERE cursor<? AND cid=? ORDER BY cursor DESC LIMIT 11",
    [100, cid],
  );
  assert.match(JSON.stringify(plan), /orbit_conflicts_by_card/);
  const expected = { total: 1, entries: [entry], next: null };
  assert.deepEqual(a.inspect(null, cid), expected);
  assert.equal(a.inspect(entry.cursor, cid).entries.length, 0);
  assert.equal(a.inspect(entry.cursor, cid).total, 1);
  assert.equal(a.inspect(null, Number(other)).total, 0);
  assert.deepEqual(a.db.query("SELECT ease FROM revlog"), [[4]]);
  // Simulate a paired profile predating card-specific inspection.
  a.db.query("DROP TABLE orbit_conflict_cards");
  a.db.close();
  const upgraded = connect(mac);
  assert.deepEqual(upgraded.inspect(null, cid), expected);
  const result = upgraded.resolve({ ...entry, choice: "keep" });
  // The comparison is from 2, but the inbox counts include the eleven
  // later conflicts too. The receipt must identify the whole snapshot.
  assert.equal(entry.cursor, 2);
  assert.equal(result.cursor, 13);
  assert.equal(result.remaining, 11);
  assert.equal(upgraded.inspect(null, cid).total, 0);
  assert.equal(upgraded.inspect(null).total, 11);
  assert.deepEqual(upgraded.db.query("SELECT ease FROM revlog"), [[4]]);
});
