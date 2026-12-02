import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { python, root } from "@orbit/collection/test-engine";
import type { Commands } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("collection tools groups duplicate field values like Anki and returns note IDs for the browser", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-duplicate-groups-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const databasePath = join(dir, "collection.anki2");
  const expected = JSON.parse(
    execFileSync(python, [join(root, "apps/api/test/fixtures/duplicate-groups.py"), databasePath], {
      encoding: "utf8",
    }),
  );
  const server = await listen(async (command, input) => {
    if (command === "browserMatchIds") {
      const search = input as Commands["browserMatchIds"]["input"];
      assert.equal(search.mode, "notes");
      assert.equal(search.scope, "all");
      return expected.limited[search.query].ids;
    }
    assert.equal(command, "collectionReadContext");
    return { databasePath, collectionId: "test" } as Commands[typeof command]["output"];
  }, true);
  t.after(() => server.close());
  const url = new URL(server.url);
  const rpc = async (command: string, input: object) =>
    fetch(url.origin + "/api", {
      method: "POST",
      headers: { authorization: "Bearer " + url.hash.slice(1), "content-type": "application/json" },
      body: JSON.stringify({ command, input }),
    });
  const fields = (await (await rpc("checkFields", {})).json()) as string[];
  assert.deepEqual(fields.toSorted(), expected.fields.toSorted());
  assert.deepEqual(
    fields.map((name) => name.toLowerCase()),
    expected.fields.map((name: string) => name.toLowerCase()),
  );
  assert.equal(expected.groups.Front.length, 2);
  for (const [field, groups] of Object.entries(expected.groups)) {
    const response = await rpc("findDuplicates", { field });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), groups, field);
  }
  for (const query of Object.keys(expected.limited)) {
    const response = await rpc("findDuplicates", { field: "Front", query });
    assert.deepEqual(await response.json(), expected.limited[query].groups);
  }
  for (const field of ["No such field", "deck"]) {
    const response = await rpc("findDuplicates", { field });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /existing note type/);
  }
});
