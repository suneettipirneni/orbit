import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { python, root } from "@orbit/collection/test-engine";
import type { Commands } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("bulk previews handle concurrent requests, invalid selections and replacement of the active collection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-api-batch-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const fixture = JSON.parse(
    execFileSync(python, [join(root, "packages/collection/test/fixtures/browser-batch.py"), path], {
      encoding: "utf8",
    }),
  );
  let generation = 1;
  let replaceAfterLookup = false;
  const server = await listen(async (command) => {
    assert.equal(command, "collectionReadContext");
    const collectionId = String(generation);
    if (replaceAfterLookup) {
      generation++;
      replaceAfterLookup = false;
    }
    return { databasePath: path, collectionId } as Commands[typeof command]["output"];
  }, false);
  try {
    const url = new URL(server.url);
    const rpc = (command: string, input: object) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          authorization: "Bearer " + url.hash.slice(1),
          "content-type": "application/json",
        },
        body: JSON.stringify({ command, input }),
      });
    const tags = () => rpc("batchTagSummary", { cardIds: fixture.cardIds });
    const decks = () => rpc("moveDestinations", {});
    const [a, b, c] = await Promise.all([
      tags(),
      decks(),
      rpc("batchTagSummary", { noteIds: [1] }),
    ]);
    assert.deepEqual(await a.json(), fixture.summary);
    assert.deepEqual(await b.json(), fixture.destinations);
    assert.equal(c.status, 400);
    assert.match((await c.json()).error, /selected notes no longer exist/);
    replaceAfterLookup = true;
    assert.match((await (await tags()).json()).error, /collection changed/);
    await server.whileCollectionReadsSuspended(async () => {
      for (const response of await Promise.all([decks(), tags()]))
        assert.equal(response.status, 400);
    });
    assert.deepEqual(await (await tags()).json(), fixture.summary);
  } finally {
    await server.close();
  }
});
