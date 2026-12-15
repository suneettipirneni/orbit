import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { browserActions } from "../../../packages/collection/src/native/browser/actions.ts";
import { collectionHistory } from "../../../packages/collection/src/native/history.ts";
import {
  prepareTimeline,
  timeMachine,
} from "../../../packages/collection/src/native/time-machine.ts";
import { fixture } from "./fixture.ts";
import { auditPair } from "./writers/audit.ts";
import { snapshot } from "./writers/snapshot.ts";

async function trackedBrowser(t: TestContext) {
  const { db, audit } = await auditPair(fixture(t));
  const storage = new DatabaseSync(":memory:");
  t.after(() => storage.close());
  prepareTimeline(storage);
  const timeline = timeMachine(
    db,
    () => storage,
    "test",
    () => [],
    () => [],
    () => [],
  );
  const core = timeline.tracked("Browser");
  const browser = browserActions(core);
  const cardIds = db.query("SELECT id FROM cards ORDER BY id LIMIT 1").map(([id]) => Number(id));
  let ticket = "";
  const menu = collectionHistory(core, (event) => {
    ticket = JSON.parse(event.slice("history ".length)).ticket;
  });
  function apply(direction: "undo" | "redo") {
    menu.update();
    menu.apply({ ticket, direction });
  }

  // The history view uses a different database from the collection.
  // A rollback cannot erase an entry that the wrapper wrote too early.
  //
  //   command -> collection changes -> enqueue -> commit -> record history
  //                                     X
  //                           roll back both changes
  const events = () => storage.prepare("SELECT * FROM timeline_log ORDER BY seq").all();
  // Installing a trigger is itself a schema change that clears Anki's
  // undo stack. Install before the original edit and count successful
  // enqueues so the failure lands on the inverse command.
  function arm(allow = 0) {
    db.query("CREATE TEMP TABLE budget(remaining INTEGER)");
    db.query("INSERT INTO budget VALUES (?)", [allow]);
    db.query(`CREATE TEMP TRIGGER fail_capture BEFORE INSERT ON orbit_outbox
      BEGIN
        SELECT RAISE(ABORT,'journal failed') WHERE (SELECT remaining FROM budget)=0;
        UPDATE budget SET remaining=remaining-1;
      END`);
  }
  function fail(action: () => void) {
    const before = snapshot(db);
    const log = events();
    try {
      assert.throws(action, /journal failed/);
      // Check before dropping the trigger. DDL itself clears history,
      // so checking afterward could hide an unsafe inverse left behind.
      const status = db.invoke<{ undo: string; redo: string }>("GetUndoStatus");
      assert.equal(status.undo, "");
      assert.equal(status.redo, "");
    } finally {
      db.query("DROP TRIGGER fail_capture");
      db.query("DROP TABLE temp.budget");
    }
    assert.deepEqual(snapshot(db), before);
    assert.deepEqual(events(), log);
    for (const table of ["orbit_outbox", "orbit_touched", "orbit_shadow"])
      assert.deepEqual(db.query("SELECT 1 FROM " + table), []);
  }
  async function commit(action: () => void) {
    const before = events().length;
    await audit(() => {
      action();
      assert.deepEqual(db.query("SELECT count(*) FROM orbit_outbox"), [[1]]);
    });
    assert(events().length > before);
  }
  return {
    arm,
    apply,
    fail,
    commit,
    mark: (marked: boolean) => browser.setNotesMarked({ cardIds, marked }),
    tag: (mode: "add" | "remove") => browser.changeTags({ cardIds, mode, tags: "planet" }),
  };
}

test("computed browser tag commands only record successful edits", async (t) => {
  const { arm, tag, mark, fail, commit } = await trackedBrowser(t);
  for (const edit of [() => tag("add"), () => tag("remove"), () => mark(true), () => mark(false)]) {
    arm();
    fail(edit);
    await commit(edit);
  }
});

for (const direction of ["undo", "redo"] as const) {
  test("a failed menu " + direction + " leaves no phantom history", async (t) => {
    const { arm, tag, apply, fail, commit } = await trackedBrowser(t);
    arm(direction === "undo" ? 1 : 2);
    await commit(() => tag("add"));
    if (direction === "redo") await commit(() => apply("undo"));
    fail(() => apply(direction));
    assert.throws(() => apply(direction), /Collection history changed/);
    // Anki consumes the failed step. Express the same intent as a new
    // edit, then exercise both directions on the rebuilt menu stack.
    await commit(() => tag(direction === "undo" ? "remove" : "add"));
    await commit(() => apply("undo"));
    await commit(() => apply("redo"));
  });
}
