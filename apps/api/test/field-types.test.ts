import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { python, root } from "@orbit/collection/test-engine";
import type { Commands } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("the web field picker rejects an old collection even when its path is reused", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-fields-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const fixture = JSON.parse(
    execFileSync(
      python,
      [join(root, "packages/collection/test/fixtures/text-import-targets.py"), dir],
      { encoding: "utf8" },
    ),
  );
  const databasePath = join(dir, "remember-note-type.anki2");
  let generation = 0;
  const server = await listen(async (command) => {
    assert.equal(command, "collectionReadContext");
    // Replace the collection between the path lookup and the identity check.
    const collectionId = generation++ === 0 ? "original" : "restored";
    return { databasePath, collectionId } as Commands[typeof command]["output"];
  }, false);
  try {
    const url = new URL(server.url);
    const openPicker = () =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          authorization: "Bearer " + url.hash.slice(1),
          "content-type": "application/json",
        },
        body: JSON.stringify({ command: "fieldTypes", input: {} }),
      });
    const stale = await openPicker();
    assert.equal(stale.status, 400);
    assert.match((await stale.json()).error, /open collection changed/i);
    const reopened = await openPicker();
    assert.equal(reopened.status, 200);
    assert.deepEqual(await reopened.json(), fixture["remember-note-type"].fieldTypes);
  } finally {
    await server.close();
  }
});
