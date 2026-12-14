import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { studyActions } from "../../api/src/study/actions.ts";
import { StudySession } from "../../api/src/study/session.ts";
import { studyScheduler } from "../../../packages/anki-renderer/src/node/study/index.ts";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { fixture } from "./fixture.ts";

test("a failed command receipt rolls back the grade and its already sealed packet", (t) => {
  const { mac, connect } = fixture(t);
  const a = connect(mac);
  const study = studyScheduler(a.db);
  const { cardId, turn } = study.schedulerQueue({ deckId: 1 })!;
  const commandId = randomBytes(16).toString("hex");
  const input = { deckId: 1, cardId, turn, rating: 3, elapsedMs: 700, commandId };
  const state = () =>
    [
      "cards",
      "decks",
      "revlog",
      "orbit_outbox",
      "orbit_proposals",
      "orbit_shadow",
      "orbit_grade_commands",
    ].map((table) => a.db.query("SELECT * FROM " + table));
  const before = state();
  a.db.query(
    "CREATE TEMP TRIGGER reject_receipt BEFORE INSERT ON orbit_grade_commands BEGIN SELECT RAISE(ABORT,'receipt failed'); END",
  );
  assert.throws(() => study.schedulerGrade(input));
  assert.deepEqual(state(), before);
  assert.equal(study.schedulerGradeResult({ commandId }), null);
  a.db.query("DROP TRIGGER reject_receipt");
  const entry = study.schedulerGrade(input);
  assert(entry);
  assert.deepEqual(study.schedulerGradeResult({ commandId }), entry);
  assert.equal(entry.operationId, a.pending().packets[0].id);
  assert.equal(study.schedulerLog({ entries: [entry] }).canUndo, true);
  study.schedulerUndo({ entry });
  // A past answer is still a completed command. Retrying it after
  // undo must not bring that answer back or consume the new turn.
  const next = study.schedulerQueue({ deckId: 1 })!;
  assert.deepEqual(study.schedulerGrade(input), entry);
  assert.throws(() => study.schedulerGrade({ ...input, rating: 1 }), /different answer/);
  assert.equal(study.schedulerQueue({ deckId: 1 })!.turn, next.turn);
  assert.equal(a.status().pending, 2);
  assert.deepEqual(a.db.query("SELECT ease FROM revlog"), []);
});

test("desktop and web resolve a lost worker reply by the original ticket after reopening", async (t) => {
  const { mac, config, cleanup } = fixture(t);
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  function start() {
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Uncertain",
    });
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
    });
    return engine;
  }
  let owner = start();
  await owner.ready;
  const session = new StudySession(await owner.call("schedulerDeck", { deckId: 1 }));
  const card = await owner.call("schedulerQueue", { deckId: 1 });
  assert(card);
  session.present(card);
  const ticket = session.turn;
  let submissions = 0;
  let lookups = 0;
  const actions = studyActions(
    async (command, input) => {
      if (command === "schedulerGrade") {
        submissions++;
        await owner.call(command, input);
        owner.close();
        await owner.closed;
        owner = start();
        await owner.ready;
        throw Error("Reply channel closed");
      }
      if (command === "schedulerGradeResult") lookups++;
      return owner.call(command, input);
    },
    async () => "",
  );
  await actions.commit(session, { id: session.id, turn: ticket, rating: 4 });
  assert.equal(submissions, 1);
  assert.equal(lookups, 1);
  assert.equal(session.entries.length, 1);
  const receipt = await owner.call("schedulerGradeResult", { commandId: ticket });
  assert.deepEqual(receipt, session.entries[0]);
  const summary = await actions.summary(session);
  assert.deepEqual(summary.ratings, [0, 0, 0, 1]);
  assert.equal(summary.canUndo, false);
  assert.equal((await owner.call("syncActivity", {})).orbit?.pending, 1);
  const next = await actions.queue(session);
  assert(next);
  assert.notEqual(next.cardId, card.cardId);
  await assert.rejects(
    actions.commit(session, { id: session.id, turn: ticket, rating: 4 }),
    /already changed/,
  );
  assert.equal(submissions, 1);
});
