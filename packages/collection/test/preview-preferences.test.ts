import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { browserCommands } from "../src/native/browser/index.ts";
import { config } from "../src/native/config.ts";

test("preview back-only preference uses Anki's collection key and survives reopen", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-preview-pref-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "collection.anki2");
  {
    using core = openCollection(path, { create: true });
    const commands = browserCommands(core);
    assert.deepEqual(commands.previewPreferences(), { backOnly: false });
    commands.setPreviewBackOnly({ enabled: true });
    assert.equal(config(core, "previewBothSides", false), true);
  }
  {
    using core = openCollection(path);
    const commands = browserCommands(core);
    assert.deepEqual(commands.previewPreferences(), { backOnly: true });
    commands.setPreviewBackOnly({ enabled: false });
    assert.deepEqual(commands.previewPreferences(), { backOnly: false });
  }
});
