import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Commands, NoteDetails } from "@orbit/contracts";
import { readNoteDetails } from "../src/note-details.ts";
import { readEditorDuplicates } from "../src/editor-duplicates.ts";
import { python } from "./legacy-engine.ts";

type Dupe = Commands["editorDuplicates"];

for (const normalization of ["normalized", "raw"]) {
  test(
    "Node inspector and duplicate results agree with Anki for " + normalization + " fields",
    async (t) => {
      const dir = await mkdtemp(join(tmpdir(), "orbit-inspector-read-"));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const path = join(dir, "collection.anki2");
      const expected: {
        details: [number, NoteDetails][];
        duplicates: [Dupe["input"], Dupe["output"]][];
        missingDeck: string;
      } = JSON.parse(
        execFileSync(
          python,
          [join(import.meta.dirname, "fixtures/inspector-reads.py"), path, normalization],
          { encoding: "utf8" },
        ),
      );
      for (const [id, details] of expected.details)
        assert.deepEqual(await readNoteDetails(path, id, expected.missingDeck), details);
      for (const [input, matches] of expected.duplicates)
        assert.deepEqual(await readEditorDuplicates(path, input), matches);
      await assert.rejects(readNoteDetails(path, 12345), /no longer exists/);
      await assert.rejects(
        readEditorDuplicates(path, { modelId: 12345, firstField: "Missing", index: 0 }),
        /no longer exists/,
      );
    },
  );
}
