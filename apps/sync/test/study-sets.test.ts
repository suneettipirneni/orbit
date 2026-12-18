import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { studyPath } from "../../../packages/collection/src/native/study-set-storage.ts";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { fixture, grade } from "./fixture.ts";

const signal = () => AbortSignal.timeout(5000);
const collectionId = "paired";

async function pair(t: TestContext) {
  const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  function open(path: string) {
    const peer = connect(path);
    const shelf = studySetStore(peer.db, path, collectionId);
    cleanup.push(() => shelf.close());
    const { editStudySet: edit, studySets: list, studySetCards, timeMachine } = shelf.routes;
    return {
      ...peer,
      routes: shelf.routes,
      list,
      timeMachine,
      cards: (id: string) => studySetCards({ collectionId, id }).ids.sort(),
      create: (name: string, ids: number[]) => edit({ collectionId, action: "create", name, ids })!,
      change: (id: string, action: "add" | "remove", ids: number[]) =>
        edit({ collectionId, action, id, ids }),
      rename: (id: string, name: string) => edit({ collectionId, action: "rename", id, name }),
      remove: (id: string) => edit({ collectionId, action: "delete", id }),
      restore: (id: string, deletedAt: number) =>
        edit({ collectionId, action: "restore", id, deletedAt }),
      sync: () => peer.step(false, signal()),
      close() {
        shelf.close();
        peer.db.close();
      },
    };
  }
  const a = open(mac),
    b = open(phone);
  const ids = a.db.query("SELECT id FROM cards ORDER BY id").map(([id]) => Number(id));
  const flush = async () => {
    for (const peer of [a, b, a]) {
      let page = await peer.sync();
      // The relay may have no more incoming deltas while a local upload still has fragments.
      for (let i = 0; i < 16 && (page.more || page.pending); i++) page = await peer.sync();
      assert.equal(page.more, false);
    }
    for (const peer of [a, b]) {
      assert.equal(peer.status().conflicts, 0);
      assert.equal(peer.status().pending, 0);
    }
  };
  return { a, b, ids, flush, restart: () => open(phone) };
}

test("independent offline membership, rename and review deltas survive restart and a lost receipt", async (t) => {
  const {
    a,
    b,
    ids: [one, two, three],
    flush,
    restart,
  } = await pair(t);
  const id = a.create("Patterns", [one, two]);
  assert.equal(a.status().pending, 1);
  await flush();
  assert.equal(b.timeMachine({ setId: id }).activity.length, 0);
  b.change(id, "remove", [one]);
  b.rename(id, "Physics");
  b.close();
  grade(a.db, "good");
  const before = a.db.invoke("OrbitReviewSteps");
  a.change(id, "add", [three]);
  a.change(id, "add", [three]);
  assert.equal(a.status().pending, 2);
  await a.sync();
  const resumed = restart();
  const response = await resumed.exchange(signal());
  assert.deepEqual(await resumed.exchange(signal()), response);
  assert.deepEqual(
    response.changes.map((c) => c.verdict),
    ["accepted", "accepted", "rebased", "accepted"],
  );
  assert(!response.changes.some((c) => Buffer.from(c.body, "hex").includes("Physics")));
  for (const peer of [resumed, a]) {
    const page = await peer.sync();
    assert(page.keys?.includes("studySets"));
    assert.deepEqual(peer.cards(id), [two, three].sort());
    assert.deepEqual(peer.list().sets, [{ id, name: "Physics", count: 2 }]);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
    assert.equal(peer.status().pending, 0);
  }
  assert.deepEqual(a.db.invoke("OrbitReviewSteps"), before);
});

test("delete hides a late add, restore recovers it and concurrent identical titles preserve both sets", async (t) => {
  const {
    a,
    b,
    ids: [one, two, three],
    flush,
  } = await pair(t);
  const id = a.create("Exam", [one]);
  await flush();
  a.remove(id);
  b.change(id, "add", [two, three]);
  b.rename(id, "Revision");
  await flush();
  const deleted = b.list().deleted![0];
  assert.equal(deleted.name, "Revision");
  assert.equal(deleted.count, 3);
  assert.throws(() => b.cards(id), /no longer available/);
  assert.throws(() => a.restore(id, deleted.deletedAt - 1));
  b.restore(id, deleted.deletedAt);
  await flush();
  assert.deepEqual(a.cards(id), [one, two, three].sort());
  assert.throws(() => a.restore(id, deleted.deletedAt));
  const left = a.create("Calculus", [two]);
  const right = b.create("Calculus", [one]);
  await flush();
  assert.notEqual(left, right);
  assert.deepEqual(a.list().sets, b.list().sets);
  assert.deepEqual(
    a.list().sets.map((row) => row.name),
    ["Calculus", "Calculus (2)", "Revision"],
  );
  assert.deepEqual(a.cards(right), [one]);
  assert.deepEqual(b.cards(left), [two]);
});

test("outbox failure rolls back the set, members, proposals and timeline together", async (t) => {
  const { a, ids } = await pair(t);
  a.db.query(
    "CREATE TEMP TRIGGER no_space BEFORE INSERT ON orbit_outbox BEGIN SELECT RAISE(ABORT,'disk full'); END",
  );
  assert.throws(() => a.create("Blocked", ids));
  for (const table of [
    "orbit_sets",
    "orbit_set_cards",
    "orbit_proposals",
    "orbit_shadow",
    "orbit_touched",
  ]) {
    assert.deepEqual(a.db.query("SELECT * FROM " + table), []);
  }
  assert.equal(a.timeMachine().activity.length, 0);
  assert.equal(a.status().pending, 0);
});

test("a paired desktop upgrades legacy sets once without reimporting removed cards", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const path = join(mac, "collection.anki2");
  const id = randomUUID();
  {
    using db = openCollection(path);
    const [[created]] = db.query("SELECT crt FROM col");
    using legacy = new DatabaseSync(studyPath(path, Number(created)));
    legacy.exec("CREATE TABLE sets(id TEXT PRIMARY KEY,name TEXT,refs TEXT)");
    legacy
      .prepare("INSERT INTO sets VALUES(?,?,?)")
      .run(id, "Legacy", JSON.stringify([{ note_guid: "missing", card_ord: 1 }]));
  }
  const first = connect(mac);
  assert.equal(first.status().pending, 1);
  first.db.invoke("OrbitSync", {
    action: "editStudySet",
    edit: { op: "remove", id, refs: [{ note_guid: "missing", card_ord: 1 }] },
  });
  first.db.close();
  const a = connect(mac);
  assert.equal(a.status().pending, 2);
  await a.step(false, signal());
  const b = connect(phone);
  await b.step(false, signal());
  assert.deepEqual(b.db.query("SELECT id,name FROM orbit_sets"), [[id, "Legacy"]]);
  assert.deepEqual(b.db.query("SELECT * FROM orbit_set_cards"), []);
});

test("removing one member from a large offline set sends only its delta", async (t) => {
  const { a, b, flush } = await pair(t);
  const id = randomUUID();
  const refs = Array.from({ length: 2048 }, (_, i) => ({ note_guid: "offline-" + i, card_ord: 0 }));
  a.db.invoke("OrbitSync", {
    action: "editStudySet",
    edit: { op: "create", set: { id, name: "Large", refs } },
  });
  await flush();
  assert.equal(b.list().sets[0].count, refs.length);
  b.db.invoke("OrbitSync", { action: "editStudySet", edit: { op: "remove", id, refs: [refs[9]] } });
  const { changes } = await b.exchange(signal());
  assert.equal(changes.length, 1);
  assert(Buffer.from(changes[0].body, "hex").length < 1024);
  await flush();
  assert.equal(a.list().sets[0].count, refs.length - 1);
});

test("invalid patch selection publishes neither a set nor a recoverable deletion", async (t) => {
  const { a, ids } = await pair(t);
  const { text } = a.routes.createStudyPatch({ collectionId, ids, exact: true });
  a.routes.queueStudyPatch({ collectionId, text, name: "Study" });
  const { token } = a.routes.studyPatchPreview()!;
  assert.throws(
    () => a.routes.decideStudyPatch({ action: "apply", token, ids, keepAs: "Invalid" }),
    /pending changes/,
  );
  assert.equal(a.status().pending, 0);
  assert.deepEqual(a.list().sets, []);
  assert.deepEqual(a.list().deleted, []);
});

test("expired deletions cannot be restored by a stale view", async (t) => {
  const { a, ids, flush } = await pair(t);
  const id = a.create("Archive", ids);
  a.remove(id);
  await flush();
  // Simulate a profile that has been offline for longer than the restore window.
  const expired = Date.now() - 31 * 86400_000;
  a.db.query("UPDATE orbit_sets SET deleted_at=? WHERE id=?", [expired, id]);
  // The test clock edit itself is a real write. Drain it first so a
  // failed restore must still leave an empty outbox.
  assert.equal(a.status().pending, 1);
  await flush();
  assert.deepEqual(a.list().deleted, []);
  assert.throws(() => a.restore(id, expired));
  assert.equal(a.status().pending, 0);
});
