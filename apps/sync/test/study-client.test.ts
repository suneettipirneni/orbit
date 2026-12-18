import { createShelf, updateMembership } from "../../../packages/study-sync/src/shelf.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createStudyClient } from "../../../packages/study-sync/src/collection.ts";
import { createReviewer } from "../../../packages/study-sync/src/reviewer.ts";
import { createCardBrowser } from "../../../packages/study-sync/src/browser.ts";
import { fixture } from "./fixture.ts";

test("the TypeScript study client shares presentation and edit receipts with native replay", async (t) => {
  const { mac, phone, connect } = fixture(t);
  const local = connect(mac),
    peer = connect(phone);
  const host = {
    studyMedia: "file:///local/collection.media/",
    async study(request: string) {
      const input = JSON.parse(request);
      return JSON.stringify(local.db.invoke("OrbitStudy", { ...input, paired: true }));
    },
  };
  local.db.invoke("OrbitStudyStorage", { folder: mac, paired: true });
  const shelf = createShelf(host);
  await assert.rejects(shelf.set("missing"), /study set is no longer available/);
  const study = createStudyClient(host);
  const browser = createCardBrowser(study);
  const reviewer = createReviewer(host);
  await assert.rejects(host.study(JSON.stringify({ action: "DBCommand", sql: "SELECT 1" })));
  const open = await reviewer.next("1");
  assert(open);
  assert.equal(open.face.media, host.studyMedia);
  const card = await study.detail(open.cardID);
  const page = await browser.browse("", "", null);
  assert(page.rows.some((row) => row.id === open.cardID));
  const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid: card.draft.id });
  note.fields[1] = "Updated by peer";
  peer.db.invoke("UpdateNotes", { notes: [note] });
  const [packet] = peer.pending().packets;
  const receipt = await local.applyCooperatively(1, { ...packet, verdict: "accepted" });
  assert.equal(receipt.turnInvalidated, true);
  assert.equal((await reviewer.refreshReview("1", open.id, "session")).turn, undefined);
  await assert.rejects(reviewer.grade(open.id, "good", "session"), /card has changed/);
  const stale = JSON.parse(
    await study.submitNote(JSON.stringify({ ...card.draft, tags: "local" }), null),
  );
  assert.equal(stale.fields[1], "Updated by peer");
  const updated = JSON.stringify({ ...stale, tags: "local" });
  const ticket = "1".repeat(32);
  assert.equal(await study.submitNote(updated, ticket), "null");
  assert.equal(await study.noteSaved(ticket, updated), true);
  const fresh = await reviewer.next("1");
  assert(fresh);
  assert.notEqual(open.id, fresh.id);
  assert.match(fresh.face.back, /Updated by peer/);
  const steps = await reviewer.grade(fresh.id, "good", "session");
  assert(steps.length);
  assert.deepEqual(await reviewer.gradeResult(fresh.id, "good", "session"), steps);
  await reviewer.undoReview(steps[0]);
  await assert.rejects(reviewer.undoReview(steps[0]));
  assert.deepEqual(
    (await shelf.history()).map((e) => e.source),
    ["Good", "Undo"],
  );
  const [selected] = await shelf.cards([open.cardID], []);
  await updateMembership(shelf, "Exam", [selected.ref], false);
  const row = (await shelf.sets(false)).find((s) => s.name === "Exam");
  assert(row?.id);
  assert.deepEqual((await shelf.set(row.id)).refs, [selected.ref]);
  const change = [{ card: selected, suspend: true }];
  const step = await shelf.change(change, false);
  await assert.rejects(shelf.change(change, false), /selection changed/);
  await shelf.undo(step);
  await assert.rejects(shelf.undo(step));
  await shelf.clearHistory();
  assert.deepEqual(await shelf.history(), []);
  assert.deepEqual((await shelf.set(row.id)).refs, [selected.ref]);
  assert.deepEqual(local.db.query("SELECT id FROM revlog"), []);
});

test("a queue emptied outside the reviewer rejects the stale turn without grading", async (t) => {
  const { mac, connect } = fixture(t);
  const { db } = connect(mac);
  const host = {
    studyMedia: "file:///local/collection.media/",
    async study(input: string) {
      return JSON.stringify(db.invoke("OrbitStudy", { ...JSON.parse(input), paired: true }));
    },
  };
  const reviewer = createReviewer(host);
  const turn = await reviewer.next("1");
  assert(turn);
  const cardIds = await createStudyClient(host).matchingCards("");
  db.invoke("BuryOrSuspendCards", { cardIds, mode: "BURY_USER" });
  await assert.rejects(reviewer.grade(turn.id, "good", "session"), /card has changed/);
  assert.deepEqual(db.query("SELECT id FROM revlog"), []);
});
