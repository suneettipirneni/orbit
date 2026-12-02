import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { CreationOptions, EditTarget } from "@orbit/contracts";
import { python, root, startEngine } from "./legacy-engine.ts";
import { readCreationOptions } from "../src/creation-options.ts";

test("Node add and copy drafts match Anki, with pinned fields, filtered siblings and cardless notes", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-create-drafts-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "collection.anki2");
  const fixture: {
    previous: Record<string, string>;
    targets: (EditTarget | null)[];
    drafts: CreationOptions[];
  } = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/creation-options.py"), path], {
      encoding: "utf8",
    }),
  );
  const guids = new Set<string>();
  for (const [i, target] of fixture.targets.entries()) {
    const { guid, ...draft } = await readCreationOptions(
      path,
      fixture.previous,
      target ?? undefined,
    );
    const expected = fixture.drafts[i];
    assert.deepEqual(
      { ...draft, guid: expected.guid },
      {
        ...expected,
        models: expected.models.map((model) =>
          model.imageOcclusion ? { ...model, occlusionFields: { masks: 0, image: 1 } } : model,
        ),
      },
    );
    assert.ok(guid.length > 0 && guid.length <= 10 && !guids.has(guid));
    guids.add(guid);
  }
  const target = fixture.targets[2]!;
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
  try {
    await engine.call("collectionReadContext", {});
    const draft = await readCreationOptions(path, {}, target);
    const model = draft.models.find((m) => m.id === draft.modelId)!;
    const payload = {
      guid: draft.guid,
      modelId: draft.modelId,
      deckId: draft.deckId,
      fields: draft.copy!.values,
      names: model.fields.map((f) => f.name),
      tags: draft.copy!.tags.join(" "),
    };
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const source = () =>
        db.prepare("SELECT * FROM cards WHERE nid=? ORDER BY id").all(draft.copy!.noteId);
      const history = () => db.prepare("SELECT * FROM revlog ORDER BY id").all();
      const before = source(),
        log = history();
      assert.ok(log.length);
      await engine.call("createNote", payload);
      await engine.call("createNote", payload);
      const copies = db
        .prepare("SELECT c.* FROM cards c JOIN notes n ON c.nid=n.id WHERE n.guid=?")
        .all(draft.guid);
      assert.equal(copies.length, 2);
      for (const c of copies) {
        assert.equal(c.did, draft.deckId);
        assert.deepEqual([c.type, c.queue, c.ivl, c.reps, c.odid, c.flags], [0, 0, 0, 0, 0, 0]);
      }
      assert.deepEqual(source(), before);
      assert.deepEqual(history(), log);
      const remembered = await engine.call("collectionReadContext", { includePreviousNotes: true });
      assert.equal(remembered.previousNotes?.[draft.modelId], draft.guid);
    } finally {
      db.close();
    }
  } finally {
    engine.close();
    await engine.closed;
  }
});
