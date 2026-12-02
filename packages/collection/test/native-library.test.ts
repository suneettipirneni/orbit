import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { libraryCommands } from "../src/native/library.ts";

test("library exposes the active scheduler boundary after rollover preferences change", async () => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-library-clock-"));
  try {
    using core = openCollection(join(dir, "collection.anki2"), { create: true });
    const library = libraryCommands(core, "User 1");
    for (const rollover of [0, 4, 12, 23]) {
      const prefs = core.invoke<{ scheduling: { rollover: number } }>("GetPreferences");
      prefs.scheduling.rollover = rollover;
      core.invoke("SetPreferences", prefs);
      const nextDayAt = library.library().nextDayAt;
      const scheduler = core.invoke<{ nextDayAt: string }>("SchedTimingToday");
      assert.equal(nextDayAt, Number(scheduler.nextDayAt));
      assert.equal(new Date(nextDayAt * 1000).getHours(), rollover);
      assert.ok(nextDayAt > Date.now() / 1000);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
