import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import type { Call, Commands, TextPreview } from "@orbit/contracts";
import { listen } from "../src/server.ts";

test("file imports use the reviewed snapshot and commit a token once", async () => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-import-test-"));
  const path = join(directory, "planets.csv");
  const source = { path, profile: "Study", collectionId: "first" };
  const fixture = new URL(
    "../../../packages/collection/test/fixtures/note-text/collection.sqlite.gz",
    import.meta.url,
  );
  await writeFile(join(directory, "collection.anki2"), gunzipSync(await readFile(fixture)));
  let writes = 0;
  let committedPath = "";
  let logPath = "";
  let collectionId = source.collectionId;
  const call = (async (command: string, input: Commands["applyMappedNotes"]["input"]) => {
    if (command === "chooseTransferImport") return source;
    if (command === "transferContext") return { ...source, folder: directory, collectionId };
    assert.equal(input.collectionId, collectionId, "The open collection changed.");
    if (command === "verifyImportCollection") return null;
    assert.equal(command, "applyMappedNotes");
    assert.deepEqual(input.fields, ["Front", "Back"]);
    committedPath = input.path;
    const mapped = JSON.parse(await readFile(committedPath, "utf8"));
    assert.deepEqual(
      mapped.notes.map((n: { fields: string[] }) => n.fields),
      [["Mercury", "Caloris"]],
    );
    writes++;
    logPath = input.logPath;
    await writeFile(logPath, Buffer.from([0xff]));
    return { found: 1, detailsSaved: true };
  }) as Call;
  const server = await listen(call, true);
  const url = new URL(server.url);
  const post = (command: string, input: object = {}) =>
    fetch(url.origin + "/api", {
      method: "POST",
      headers: { authorization: "Bearer " + url.hash.slice(1) },
      body: JSON.stringify({ command, input }),
    });
  try {
    await writeFile(path, "#notetype:Basic\n#separator:comma\nMercury,Caloris");
    for (const privateCommand of [
      "chooseTransferImport",
      "applyMappedNotes",
      "textImportContext",
      "verifyImportCollection",
      "discardImportResult",
    ])
      assert.equal((await post(privateCommand, source)).status, 400);
    const first: TextPreview = await (await post("chooseImport", { path: "ignored" })).json();
    assert.deepEqual(first.rows, [["Mercury", "Caloris"]]);
    assert.ok(
      first.decks?.some((deck) => deck.id === first.defaults.deckId && deck.name === "Default"),
      "Import targets must include the named Default deck even when the overview hides it",
    );
    assert.ok(!JSON.stringify(first).includes(directory));
    await writeFile(path, "Earth,Luna");
    collectionId = "other";
    assert.equal((await post("parseImport", { token: first.token, delimiter: 2 })).status, 400);
    collectionId = source.collectionId;
    const db = new DatabaseSync(join(directory, "collection.anki2"));
    try {
      db.prepare(
        "INSERT OR REPLACE INTO config(key,usn,mtime_secs,val) VALUES ('matchScope',0,0,?)",
      ).run(Buffer.from("1"));
    } finally {
      db.close();
    }
    const next: TextPreview = await (
      await post("parseImport", { token: first.token, delimiter: 2 })
    ).json();
    assert.equal(next.delimiter, 4);
    assert.equal(next.defaults.scope, 1);
    assert.deepEqual(next.decks, first.decks);
    assert.notEqual(next.token, first.token);
    assert.equal(
      (await post("commitImport", { token: first.token, options: first.defaults })).status,
      400,
    );
    const input = { token: next.token, options: next.defaults };
    const results = await Promise.all([post("commitImport", input), post("commitImport", input)]);
    for (const res of results) {
      assert.equal(res.status, 200);
      const summary = await res.json();
      assert.equal(summary.found, 1);
      assert.match(summary.warning, /Detailed results are unavailable/);
    }
    // One ImportResponse.Log.new entry with a single string field, and found_notes = 1.
    await writeFile(logPath, Buffer.from([0x0a, 9, 0x12, 7, ...Buffer.from("Mercury"), 0x50, 1]));
    assert.deepEqual(
      await Promise.all([post("commitImport", input), post("commitImport", input)]).then(
        (results) => results.map((r) => r.status),
      ),
      [200, 200],
    );
    assert.equal(writes, 1);
    await assert.rejects(readFile(committedPath), { code: "ENOENT" });
    const page = { token: next.token, group: "new", offset: 0 };
    assert.deepEqual(await (await post("importRows", page)).json(), [["Mercury"]]);
    assert.equal((await post("discardImport", { token: first.token })).status, 400);
    collectionId = "second";
    assert.equal((await post("commitImport", input)).status, 400);
    assert.equal((await post("importRows", page)).status, 400);
    await server.clearImports();
    await assert.rejects(readFile(logPath), { code: "ENOENT" });
    assert.equal((await post("commitImport", input)).status, 400);
  } finally {
    await server.close();
    await rm(directory, { recursive: true, force: true });
  }
});
