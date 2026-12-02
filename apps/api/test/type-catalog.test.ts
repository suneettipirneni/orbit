import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { python, root, startEngine } from "@orbit/collection/test-engine";
import { batchReader } from "../src/batch-reader.ts";
import { collectionReads } from "../src/collection-reads.ts";
import { catalogExamples } from "../src/type-catalog.ts";

for (const state of ["empty", "populated"]) {
  test(state + " note type catalog matches Anki", async () => {
    const directory = await mkdtemp(join(tmpdir(), "orbit-type-catalog-"));
    const path = join(directory, "collection.anki2");
    const reader = batchReader();
    try {
      const expected = JSON.parse(
        execFileSync(
          python,
          [join(root, "packages/collection/test/fixtures/type-catalog.py"), path, state],
          {
            encoding: "utf8",
            env: { ...process.env, PYTHONPATH: join(root, "packages/anki-renderer/test/oracle") },
          },
        ),
      );
      const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
      try {
        const reads = collectionReads(engine.call);
        const source = await reads.current((databasePath) => reader.catalog(databasePath));
        const commands: string[] = [];
        const actual = await catalogExamples(source, (command, input) => {
          commands.push(command);
          return engine.call(command, input);
        });
        assert.deepEqual(actual, expected);
        assert.deepEqual(commands, state === "empty" ? [] : ["catalogSampleFaces"]);
        if (state === "populated") {
          const basic = actual.find((type) => type.name === "Basic")!;
          let attempts = 0;
          const updated = await reads.current(
            async (databasePath) => {
              const catalog = await reader.catalog(databasePath);
              if (++attempts === 1) {
                await engine.call("createNote", {
                  guid: "catalog-race",
                  deckId: 1,
                  modelId: basic.id,
                  names: ["Front", "Back"],
                  fields: ["What changed?", "The collection revision."],
                  tags: "",
                });
              }
              return catalogExamples(catalog, engine.call);
            },
            { includeRevision: true },
          );
          const changed = updated.find((type) => type.id === basic.id)!;
          assert.equal(attempts, 2);
          assert.equal(changed.notes, basic.notes + 1);
          assert.equal(changed.templates[0].front, "What changed?");
        }
      } finally {
        engine.close();
        await engine.closed;
      }
    } finally {
      await reader.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
}
