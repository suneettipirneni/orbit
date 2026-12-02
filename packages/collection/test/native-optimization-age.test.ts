import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { presetCommands } from "../src/native/decks/presets.ts";

test("preset optimization age comes from native study-day timing", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-optimization-age-"));
  const path = join(dir, "collection.anki2");
  {
    using initial = openCollection(path, { create: true });
    initial.query("update col set crt=crt-86400*90");
  }
  using core = openCollection(path);
  t.after(() => rm(dir, { recursive: true, force: true }));
  const today = core.invoke<{ daysElapsed: number }>("SchedTimingToday").daysElapsed;
  assert.ok(today >= 89);
  const api = presetCommands(core);
  for (const age of [31, 30, 1]) {
    core.invoke("SetConfigJson", {
      key: "lastFsrsOptimize",
      valueJson: Buffer.from(String(today - age)).toString("base64"),
      undoable: true,
    });
    assert.equal(api.deckPresets({ deckId: 1 }).daysSinceOptimization, age);
  }
  core.invoke("SetConfigJson", {
    key: "lastFsrsOptimize",
    valueJson: Buffer.from("0").toString("base64"),
    undoable: true,
  });
  assert.equal(api.deckPresets({ deckId: 1 }).daysSinceOptimization, 0);
});
