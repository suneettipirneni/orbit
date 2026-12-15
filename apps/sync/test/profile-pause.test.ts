import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { fixture } from "./fixture.ts";

test("the local owner restores a pause before admitting stale steps and keeps grades device-local until resume", async (t) => {
  const { mac, phone, config, configFor, startRelay, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  function open(folder: string) {
    const owner = startWorkspaceEngine({
      databasePath: join(folder, "collection.anki2"),
      profile: "Study",
    });
    cleanup.push(async () => {
      owner.close();
      await owner.closed;
    });
    return owner;
  }
  for (const folder of [mac, phone])
    writeFileSync(join(folder, "orbit-sync.json"), JSON.stringify(configFor(folder)));
  const first = open(mac);
  assert.equal(await first.call("orbitPause", {}), false);
  assert.equal(await first.call("orbitPause", { paused: true }), true);
  const turn = await first.call("schedulerQueue", { deckId: 1 });
  assert(turn);
  await first.call("schedulerGrade", {
    turn: turn.turn,
    cardId: turn.cardId,
    deckId: 1,
    rating: 4,
    elapsedMs: 81,
  });
  await first.call("quitWorkspace", {});
  await first.closed;

  const second = open(mac);
  const peer = open(phone);
  assert.equal(await peer.call("orbitPause", {}), false);
  // Try a transfer before *any* local status read, as a stale tab might.
  for (const step of ["orbitSyncStep", "orbitMediaStep"] as const)
    await assert.rejects(second.call(step, { wait: false }), /Transfers paused/);
  assert.equal(await second.call("orbitPause", {}), true);
  assert.equal((await second.call("orbitLocalStatus", {}))?.pending, 1);
  assert.equal((await peer.call("orbitSyncStep", { wait: false }))?.cursor, 0);
  await second.call("orbitPause", { paused: false });
  assert.equal((await second.call("orbitSyncStep", { wait: false }))?.pending, 0);
  assert.equal((await peer.call("orbitSyncStep", { wait: false }))?.cursor, 1);
  assert.equal((await peer.call("library", {})).reviewed, 1);
});
