import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { fixture } from "./fixture.ts";

// The owner sends notifications before replying to its caller. Inspect
// those events at the command boundary without timers or a UI subscription.
for (const paired of [true, false]) {
  test(`only committed study sets refresh the shelf (paired=${paired})`, async (t) => {
    const { mac, cleanup } = fixture(t);
    const folder = paired ? mac : join(mac, "private");
    if (!paired) mkdirSync(folder);
    const databasePath = join(folder, "collection.anki2");
    let ids: number[];
    {
      using db = openCollection(databasePath, { create: !paired });
      if (!paired) {
        const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
        const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
        note.fields = ["Question", "Answer"];
        db.invoke("AddNote", { note, deckId: "1" });
      }
      ids = db.query("SELECT id FROM cards LIMIT 1").map(([id]) => Number(id));
    }
    const events: string[] = [];
    const engine = startWorkspaceEngine({ databasePath, profile: "Replica" }, (event) => {
      if (["orbitWorkspaceRefresh", "refresh", "syncActivity", "reviewInvalidated"].includes(event))
        events.push(event);
    });
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
    });
    await engine.ready;
    const { call } = engine;
    const { collectionId } = await call("studySets", {});
    const patch = await call("createStudyPatch", { collectionId, ids, exact: true });
    await call("queueStudyPatch", { collectionId, name: "Draft", text: patch.text });
    const preview = await call("studyPatchPreview", {});
    assert(preview);
    events.length = 0;
    await call("decideStudyPatch", { token: preview.token, action: "cancel" });
    await assert.rejects(
      call("editStudySet", { collectionId: "stale", action: "create", name: "Stale", ids }),
    );
    assert.deepEqual(events, []);

    const id = await call("editStudySet", { collectionId, action: "create", name: "Exam", ids });
    assert(id);
    assert.deepEqual(
      events,
      paired ? ["orbitWorkspaceRefresh", "syncActivity"] : ["orbitWorkspaceRefresh"],
    );
    events.length = 0;
    await call("editStudySet", { collectionId, action: "add", id, ids });
    await call("editStudySet", { collectionId, action: "rename", id, name: "Exam" });
    assert.deepEqual(events, []);
    if (paired) assert.equal((await call("syncActivity", {})).orbit?.pending, 1);
    // The private "Unsuspended today" list only gets entries from a
    // manual unsuspend. Clearing it must not schedule another upload.
    await call("changeCards", { cardIds: ids, action: "suspend" });
    await call("changeCards", { cardIds: ids, action: "unsuspend" });
    events.length = 0;
    await call("editStudySet", { collectionId, action: "clear" });
    assert.deepEqual(events, ["orbitWorkspaceRefresh"]);
    events.length = 0;
    await call("editStudySet", { collectionId, action: "clear" });
    assert.deepEqual(events, []);
  });
}
