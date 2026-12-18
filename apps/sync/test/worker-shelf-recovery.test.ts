import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import {
  openLocalSets,
  studyPath,
} from "../../../packages/collection/src/native/study-set-storage.ts";
import { webStudy } from "../../api/src/study/web.ts";
import { fixture } from "./fixture.ts";

async function profile(t: TestContext) {
  const { mac, phone, config, startRelay, connect, cleanup } = fixture(t);
  const relay = await startRelay();
  config.url = relay.url;
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const databasePath = join(mac, "collection.anki2");
  using db = openCollection(databasePath);
  const created = Number(db.query("SELECT crt FROM col")[0][0]);
  const file = studyPath(databasePath, created);
  const id = randomUUID();
  function saveShelf() {
    using shelf = openLocalSets(databasePath, created);
    shelf
      .prepare("INSERT INTO sets VALUES(?,?,?)")
      .run(id, "Practice", JSON.stringify([{ note_guid: "old", card_ord: 0 }]));
  }
  const events: string[] = [];
  async function open() {
    const engine = startWorkspaceEngine({ databasePath, profile: "Desktop" }, (event) =>
      events.push(event),
    );
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
    });
    await engine.ready;
    return engine;
  }
  return { file, id, saveShelf, open, events, peer: connect(phone) };
}

test("a broken desktop shelf leaves review usable and retries import after repair", async (t) => {
  const { file, id, saveShelf, open, events, peer } = await profile(t);
  writeFileSync(file, "broken");
  const { call } = await open();
  const host = webStudy(call, async () => "frame");
  const first = await host.call("startWebStudy", { deckId: 1 });
  assert(first.next);
  await assert.rejects(call("studySets", {}));
  await host.call("gradeStudyCard", { id: first.id, turn: first.next.card.turn, rating: 4 });
  assert.equal((await call("orbitLocalStatus", {}))?.pending, 1);
  assert.equal(readFileSync(file, "utf8"), "broken");
  await call("orbitSyncStep", { wait: false });
  await peer.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);

  // A repair while the app stays open must import once and immediately
  // wake the current uploader, even though the caller only listed sets.
  events.length = 0;
  unlinkSync(file);
  saveShelf();
  assert.equal((await call("studySets", {})).sets[0].id, id);
  await call("studySets", {});
  assert.equal(events.filter((event) => event === "syncActivity").length, 1);
  assert.equal((await call("orbitLocalStatus", {}))?.pending, 1);
  await call("orbitSyncStep", { wait: false });
  await peer.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(peer.db.query("SELECT id,name FROM orbit_sets"), [[id, "Practice"]]);
});

test("a damaged private timeline cannot hide sets already imported on desktop", async (t) => {
  const { file, id, saveShelf, open, events } = await profile(t);
  saveShelf();
  const first = await open();
  assert.equal((await first.call("orbitLocalStatus", {}))?.pending, 1);
  assert(!events.includes("syncActivity"), "a status read must not announce a startup import");
  first.close();
  await first.closed;
  writeFileSync(file, "damaged after import");
  const { call } = await open();
  const { sets } = await call("studySets", {});
  assert.deepEqual(sets, [{ id, name: "Practice", count: 1 }]);
  assert.equal(readFileSync(file, "utf8"), "damaged after import");
});
