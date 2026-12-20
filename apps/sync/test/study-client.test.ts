import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { createShelf, updateMembership } from "../../../packages/study-sync/src/shelf.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createStudyClient } from "../../../packages/study-sync/src/collection.ts";
import { createReviewer } from "../../../packages/study-sync/src/reviewer.ts";
import { createCardBrowser } from "../../../packages/study-sync/src/browser.ts";
import { fixture } from "./fixture.ts";

function studyHost(db: CoreCollection, paired = true) {
  return {
    studyMedia: "file:///local/collection.media/",
    async study(input: string) {
      return JSON.stringify(db.invoke("OrbitStudy", { ...JSON.parse(input), paired }));
    },
  };
}

test("the TypeScript study client shares presentation and edit receipts with native replay", async (t) => {
  const { mac, phone, connect } = fixture(t);
  const local = connect(mac),
    peer = connect(phone);
  const host = studyHost(local.db);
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
  const host = studyHost(db);
  const reviewer = createReviewer(host);
  const turn = await reviewer.next("1");
  assert(turn);
  const cardIds = await createStudyClient(host).matchingCards("");
  db.invoke("BuryOrSuspendCards", { cardIds, mode: "BURY_USER" });
  await assert.rejects(reviewer.grade(turn.id, "good", "session"), /card has changed/);
  assert.deepEqual(db.query("SELECT id FROM revlog"), []);
});

test("mobile editing escapes plain text, detects renamed decks and rechecks deletion previews", async (t) => {
  const { mac, connect } = fixture(t);
  const { db } = connect(mac);
  db.invoke("OrbitStudyStorage", { folder: mac, paired: true });
  const study = createStudyClient(studyHost(db));
  const create = (name: string) => study.submitDeck(name, null, null, null);
  await assert.rejects(create("Rocks:: "), /valid deck name/);
  const id: string = JSON.parse(await create("Rocks"));
  await assert.rejects(create("ROCKS"), /already exists/);
  const ticket = "a".repeat(32);
  const rename = () => study.submitDeck("Geology", id, "Rocks", ticket);
  assert.equal(JSON.parse(await rename()), id);
  assert.equal(await study.deckSaved(ticket, "Geology", id, "Rocks"), true);
  assert.equal(JSON.parse(await rename()), id);
  assert.deepEqual(JSON.parse(await study.submitDeck("Earth", id, "Rocks", null)), {
    saved: "Geology",
  });
  const preview = async () => JSON.parse(await study.deletionPreview("deck", id));
  const before = await preview();
  assert.equal(before.deleted, 0);
  const add = (front: string) =>
    study.submitNote(
      JSON.stringify({
        deckID: id,
        labels: ["Front", "Back"],
        fields: [front, "Shale"],
        tags: "field::rocks",
      }),
      null,
    );
  await assert.rejects(add("A\u001fB"), /control characters/);
  await assert.rejects(add(""), /first field/);
  await add("A & B\n<sample>");
  await assert.rejects(study.confirmDeletion("deck", id, before.revision), /collection changed/);
  const browser = createCardBrowser(study);
  const found = await browser.preview("tag:field::rocks", id);
  assert.equal(found.total, 1);
  const card = await study.detail(found.rows[0].id);
  assert.equal(card.draft.fields[0], "A &amp; B<br>&lt;sample&gt;");
  const after = await preview();
  assert.equal(after.deleted, 1);
  await study.confirmDeletion("deck", id, after.revision);
  assert.deepEqual(await study.matchingCards("tag:field::rocks"), []);
  await assert.rejects(add("late save"), /deck is no longer available/);
});

test("an offline mobile shelf survives reopening and rejects replacement from a stale read", async (t) => {
  const folder = mkdtempSync(join(tmpdir(), "orbit-local-shelf-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const path = join(folder, "collection.anki2");
  function openShelf(db: CoreCollection) {
    db.invoke("OrbitStudyStorage", { folder, paired: false });
    const host = studyHost(db, false);
    return { study: createStudyClient(host), shelf: createShelf(host) };
  }
  {
    using db = openCollection(path, { create: true });
    const { study, shelf } = openShelf(db);
    for (const title of ["Basalt", "Shale"])
      await study.submitNote(
        JSON.stringify({
          deckID: "1",
          fields: [title, "Rock"],
          labels: ["Front", "Back"],
          tags: "geology::rocks",
        }),
        null,
      );
    const browser = createCardBrowser(study);
    assert.deepEqual(await browser.filterValues("tag"), ["geology", "geology::rocks"]);
    assert((await browser.filterValues("deck")).includes("Default"));
    assert((await browser.filterValues("note")).includes("Basic"));
    assert((await browser.filterValues("card")).length);
    const page = await browser.browse("tag:geology", "is:new", "1");
    assert.equal(page.total, 2);
    const [one, two] = await shelf.cards(
      page.rows.map((r) => r.id),
      [],
    );
    await updateMembership(shelf, "Exam", [one.ref, one.ref], false);
    const stale = JSON.parse(await shelf.localMembership("Exam"));
    assert.deepEqual(stale.before, [one.ref]);
    await updateMembership(shelf, "Exam", [two.ref], false);
    await assert.rejects(
      shelf.editMembership(
        JSON.stringify({ op: "replace", name: "Exam", before: stale.before, refs: [] }),
      ),
      /changed|reopen/i,
    );
    assert.deepEqual((await shelf.sets(true))[1].refs, [one.ref, two.ref]);
    await updateMembership(shelf, "Exam", [one.ref], true);
  }
  using db = openCollection(path);
  const { shelf } = openShelf(db);
  const [, exam] = await shelf.sets(true);
  assert.equal(exam.name, "Exam");
  assert.equal(exam.refs.length, 1);
  await updateMembership(shelf, "Exam", [], true);
  assert.equal((await shelf.sets(true)).length, 1);
  assert.deepEqual(
    (await shelf.history()).map((row) => row.after),
    ["Included", "Included", "Absent", "Absent"],
  );
});
