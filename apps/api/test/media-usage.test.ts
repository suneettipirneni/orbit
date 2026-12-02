import { readEditableNote } from "@orbit/collection/editable-note";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { Commands } from "@orbit/contracts";
import { python, root, startEngine } from "@orbit/collection/test-engine";
import { listen } from "../src/server.ts";

test("the media inspector finds Anki's field and static references in the open collection", async (t) => {
  const base = await mkdtemp(join(tmpdir(), "orbit-media-usage-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const path = join(base, "usage.anki2");
  const expected = JSON.parse(
    execFileSync(python, [join(import.meta.dirname, "fixtures/media-usage.py"), path], {
      encoding: "utf8",
    }),
  );
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [path]);
  try {
    let scans = 0;
    const countScan = () => scans++;
    process.on("worker", countScan);
    t.after(() => process.off("worker", countScan));
    let onContext: (() => Promise<void>) | undefined;
    const server = await listen(async (command, input) => {
      if (command === "mediaUsageContext") await onContext?.();
      return engine.call(command, input);
    }, true);
    try {
      const url = new URL(server.url);
      const profile = "Web workspace";
      const rpc = (command: string, input: object) =>
        fetch(url.origin + "/api", {
          method: "POST",
          headers: {
            authorization: "Bearer " + url.hash.slice(1),
            "content-type": "application/json",
          },
          body: JSON.stringify({ command, input }),
        });
      const concurrent = await Promise.all(
        ["shared.jpg", "area & angles.png"].map(async (name) => {
          const response = await rpc("mediaUsage", { profile, name });
          return response.json();
        }),
      );
      assert.deepEqual(concurrent, [expected["shared.jpg"], expected["area & angles.png"]]);
      assert.equal(concurrent[0].notes.length, 1025);
      for (const [name, usage] of Object.entries(expected)) {
        const reply = await rpc("mediaUsage", { profile, name });
        const data = await reply.json();
        assert.equal(reply.status, 200, JSON.stringify(data));
        assert.deepEqual(data, usage, name);
      }
      assert.equal(scans, 1, "all file selections share one Node scan");
      await rpc("mediaUsage", { profile, name: "unused.mp3" });
      assert.equal(scans, 1, "selecting another file reuses the note index");
      const id = expected["area & angles.png"].notes[0];
      const editor = await readEditableNote(path, { noteId: id });
      await engine.call("saveNote", {
        noteId: id,
        revision: editor.revision,
        fields: ["Listen", "[sound:unused.mp3]"],
        tags: "changed",
      });
      const edited = await (await rpc("mediaUsage", { profile, name: "unused.mp3" })).json();
      assert.deepEqual(edited.notes, [id]);
      assert.deepEqual(edited.tags, ["changed"]);
      assert.equal(scans, 2, "editing a note invalidates its media references");
      // Commit after the first lookup, just before the server validates its revision.
      let validations = 0;
      onContext = async () => {
        if (++validations !== 2) return;
        const draft = await readEditableNote(path, { noteId: id });
        await engine.call("saveNote", {
          noteId: id,
          revision: draft.revision,
          fields: ["Listen again", "[sound:shared.jpg]"],
          tags: "latest",
        });
      };
      const changed = await (await rpc("mediaUsage", { profile, name: "unused.mp3" })).json();
      assert.deepEqual(changed.notes, [], "an edit during lookup cannot return the cached note");
      assert.equal(scans, 3, "the revision check retried the scan");
      onContext = undefined;
      const gate = new EventEmitter();
      const entered = once(gate, "entered");
      const finish = once(gate, "finish");
      onContext = async () => {
        gate.emit("entered");
        await finish;
      };
      const inFlight = rpc("mediaUsage", { profile, name: "unused.mp3" });
      await entered;
      let replacing = false;
      const restore = server.whileCollectionReadsSuspended(async () => {
        replacing = true;
        assert.equal((await rpc("fieldTypes", {})).status, 400);
        assert.equal((await rpc("mediaUsage", { profile, name: "unused.mp3" })).status, 400);
      });
      try {
        assert.equal((await rpc("mediaUsage", { profile, name: "unused.mp3" })).status, 400);
        assert.equal(
          replacing,
          false,
          "wait for the current reader before releasing the collection",
        );
      } finally {
        gate.emit("finish");
        await restore;
      }
      assert.equal((await inFlight).status, 200);
      onContext = undefined;
      assert.equal((await rpc("mediaUsage", { profile, name: "unused.mp3" })).status, 200);
      const picker = (await (
        await rpc("fieldTypes", {})
      ).json()) as Commands["fieldTypes"]["output"];
      const target = picker.models.find((type) => type.name === "Cloze");
      assert.ok(target);
      const response = await rpc("templateLayout", { modelId: target.id });
      assert.equal(response.status, 200);
      const layout: Commands["templateLayout"]["output"] = await response.json();
      const staticFile = () => rpc("mediaUsage", { profile, name: "_grid.png" });
      const before = (await (await staticFile()).json()).noteTypes;
      assert.ok(!before.includes(target.name));
      await engine.call("saveLayout", {
        modelId: target.id,
        revision: layout.revision,
        css: layout.css + "\n.card { background-image: url(_grid.png); }",
        templates: layout.templates.map((template) => ({
          ...template,
          back: template.back + '<img src="_grid.png">',
        })),
      });
      const refreshed = await Promise.all([staticFile(), staticFile()]);
      for (const response of refreshed) {
        assert.equal(response.status, 200);
        assert.deepEqual((await response.json()).noteTypes, [...before, target.name]);
      }
      await symlink(path, join(base, "usage.media", "link.png"));
      for (const name of ["missing", "../usage.anki2", ".hidden", "link.png"])
        assert.equal((await rpc("mediaUsage", { profile, name })).status, 400);
      assert.equal((await rpc("mediaUsage", { profile: "other", name: "unused.mp3" })).status, 400);
      for (const command of [
        "mediaUsageContext",
        "collectionReadContext",
        "mediaUsageRevision",
        "mediaUsageNotes",
        "mediaUsageDecks",
        "mediaUsageTemplates",
      ])
        assert.equal(
          (await rpc(command, { profile, collectionId: "token", revision: 0 })).status,
          400,
        );
    } finally {
      await server.close();
    }
  } finally {
    engine.close();
    await engine.closed;
  }
});
