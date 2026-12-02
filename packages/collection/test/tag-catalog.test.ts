import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { browserCommands } from "../src/native/browser/index.ts";

test("tag branches include implicit parents, retain note identity, and support undoable cleanup", async () => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-tag-catalog-"));
  try {
    using core = openCollection(join(dir, "collection.anki2"), { create: true });
    const catalog = browserCommands(core);
    const { entries } = core.invoke<{ entries: { id: string; name: string }[] }>(
      "GetNotetypeNames",
    );
    const ntid = entries.find((n) => n.name === "Basic")!.id;
    function add(tags: string[]) {
      const note = core.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid });
      note.fields = [tags.join(", "), "Answer"];
      note.tags = tags;
      return core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 }).noteId;
    }
    const a = add(["Plant*::Fern", "keep"]);
    const b = add(["Plant*::Moss"]);
    const other = add(["PlantA::Fern"]);
    const tags = (id: string) => core.invoke<{ tags: string[] }>("GetNote", { nid: id }).tags;
    core.invoke("SetTagCollapsed", { name: "unused", collapsed: true });
    const initial = catalog.tagCatalog();
    assert.ok(initial.names.includes("Plant*"));
    const schedule = core.query("select id,nid,queue,due,ivl,reps from cards order by id");
    const move = (names: string[], parent: string) =>
      catalog.changeTagCatalog({
        ticket: catalog.tagCatalog().ticket,
        action: { kind: "move", names, parent },
      });
    assert.throws(() => move(["Plant*", "keep"], "Plant*::Fern"), /different parent/);
    assert.throws(() => move(["missing"], "keep"), /no longer exists/);
    const request = {
      ticket: initial.ticket,
      action: {
        kind: "move" as const,
        names: ["Plant*", "Plant*::Fern", "Plant*"],
        parent: "PlantA",
      },
    };
    const moved = catalog.changeTagCatalog(request);
    assert.equal(moved.changed, 2);
    assert.deepEqual(catalog.changeTagCatalog(request), moved);
    assert.ok(tags(a).includes("PlantA::Plant*::Fern"));
    assert.deepEqual(tags(b), ["PlantA::Plant*::Moss"]);
    assert.ok(moved.undoTicket);
    catalog.undoTags({ ticket: moved.undoTicket });
    const merge = move(["Plant*::Fern", "PlantA::Fern"], "PlantA");
    assert.equal(merge.changed, 1);
    assert.ok(tags(a).includes("PlantA::Fern"));
    assert.deepEqual(tags(other), ["PlantA::Fern"]);
    assert.ok(merge.undoTicket);
    catalog.undoTags({ ticket: merge.undoTicket });
    const rootMove = move(["Plant*::Moss", "keep"], "");
    assert.deepEqual(tags(b), ["Moss"]);
    assert.ok(rootMove.undoTicket);
    catalog.undoTags({ ticket: rootMove.undoTicket });
    const rename = {
      ticket: catalog.tagCatalog().ticket,
      action: { kind: "rename" as const, name: "Plant*", newName: "分類::Flora" },
    };
    const result = catalog.changeTagCatalog(rename);
    assert.equal(result.changed, 2);
    assert.ok(result.undoTicket);
    assert.deepEqual(catalog.changeTagCatalog(rename), result);
    assert.ok(tags(a).includes("分類::Flora::Fern") && tags(a).includes("keep"));
    assert.deepEqual(tags(b), ["分類::Flora::Moss"]);
    assert.deepEqual(tags(other), ["PlantA::Fern"]);
    catalog.undoTags({ ticket: result.undoTicket });
    assert.throws(() => catalog.changeTagCatalog(rename), /Tags changed/);
    assert.ok(tags(a).includes("Plant*::Fern") && tags(b).includes("Plant*::Moss"));
    const snapshot = catalog.tagCatalog();
    core.invoke("SetTagCollapsed", { name: "unused2", collapsed: true });
    assert.throws(
      () => catalog.changeTagCatalog({ ticket: snapshot.ticket, action: { kind: "clear" } }),
      /Tags changed/,
    );
    const removal = catalog.changeTagCatalog({
      ticket: catalog.tagCatalog().ticket,
      action: { kind: "remove", name: "Plant*" },
    });
    assert.equal(removal.changed, 2);
    assert.deepEqual(tags(a), ["keep"]);
    assert.deepEqual(tags(b), []);
    assert.ok(removal.undoTicket);
    catalog.undoTags({ ticket: removal.undoTicket });
    const clear = catalog.changeTagCatalog({
      ticket: catalog.tagCatalog().ticket,
      action: { kind: "clear" },
    });
    assert.equal(clear.changed, 2);
    assert.ok(clear.undoTicket);
    assert.ok(!catalog.tagCatalog().names.includes("unused2"));
    assert.ok(catalog.tagCatalog().names.includes("Plant*"));
    catalog.undoTags({ ticket: clear.undoTicket });
    assert.ok(catalog.tagCatalog().names.includes("unused2"));
    assert.deepEqual(
      core.query("select id,nid,queue,due,ivl,reps from cards order by id"),
      schedule,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
