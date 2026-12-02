import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { root, startEngine } from "@orbit/collection/test-engine";
import { listen } from "../src/server.ts";

test("authenticated local API persists a nested deck and rejects duplicate writes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "orbit-api-"));
  const engine = startEngine(join(root, "packages/collection/test/oracle/worker.py"), [
    join(directory, "collection.anki2"),
  ]);
  const server = await listen(engine.call, false).catch(async (error) => {
    engine.close();
    await engine.closed;
    throw error;
  });
  try {
    const url = new URL(server.url);
    const api = (command: string, input: object, extra: Record<string, string> = {}) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
          ...extra,
        },
        body: JSON.stringify({ command, input }),
      });
    assert.equal(
      (await api("createDeck", { name: "Unexpected" }, { authorization: "" })).status,
      403,
    );
    assert.equal(
      (await api("createDeck", { name: "Unexpected" }, { origin: "http://unrelated.example" }))
        .status,
      403,
    );
    assert.equal((await api("createDeck", { name: "Space::Moons" })).status, 200);
    assert.equal((await api("createDeck", { name: "Space::Moons" })).status, 400);
    const browse = { query: "", scope: "all", page: 0 };
    for (const pageSize of [0, 51, 1.5, "4"])
      assert.equal((await api("browseCards", { ...browse, pageSize })).status, 400);
    assert.equal((await api("browseCardGrid", { ...browse, pageSize: 4 })).status, 400);
    assert.equal((await (await api("browseCards", { ...browse, pageSize: 4 })).json()).pageSize, 4);
    const { models } = await (await api("creationOptions", {})).json();
    const modelId = models.find((model: { name: string }) => model.name === "Basic").id;
    for (const input of [
      { modelId, firstField: "Moon", index: -1 },
      { modelId, firstField: "Moon", index: 0, noteId: 0 },
      { modelId, firstField: [], index: 0 },
    ])
      assert.equal((await api("editorDuplicates", input)).status, 400);
    assert.equal((await api("setFieldPin", { modelId, name: "Front", pinned: "yes" })).status, 400);
    assert.equal((await api("createNextNote", { modelId })).status, 400);
    const range = { mode: "notes", scope: "all", query: "", anchorId: 1, targetId: 2 };
    const missing = await api("browserRowRange", range);
    assert.equal(missing.status, 400);
    assert.match(await missing.text(), /endpoint is no longer in this search/);
    for (const invalid of [
      { anchorId: -1 },
      { targetId: 2.5 },
      { sort: { column: "retrievability", direction: "asc" } },
      { sort: { column: "template", direction: "sideways" } },
    ]) {
      const response = await api("browserRowRange", { ...range, ...invalid });
      assert.equal(response.status, 400);
      assert.match(await response.text(), /Unsupported action/);
    }
    const source = await (await api("templateLayout", { modelId })).json();
    const change = { ...source, modelId, css: ".card { color: navy }" };
    const face = await (
      await api("previewLayout", {
        ...change,
        index: 0,
        ordinal: 0,
        side: "question",
        typedAnswer: "",
        values: ["From draft", "Reverse"],
        tags: "",
        noteId: 0,
      })
    ).json();
    assert.match(face.html, /From draft/);
    assert.match(face.html, /color: navy/);
    assert.equal((await api("saveLayout", change)).status, 200);
    assert.equal((await api("saveLayout", { ...change, css: "stale" })).status, 400);
    assert.equal((await api("templateAssets", {})).status, 400);
    assert.equal((await api("customStudyOptions", { deckId: 0 })).status, 400);
    for (const invalid of [
      { mode: "newLimit", amount: 1.5 },
      { mode: "forgotten", amount: 31 },
      { mode: "ahead", amount: -1 },
      { mode: "cram", amount: 10, kind: "all", include: [42], exclude: [] },
      { mode: "unused", amount: 1 },
    ])
      assert.equal(
        (await api("applyCustomStudy", { ticket: "0".repeat(32), ...invalid })).status,
        400,
      );
    assert.equal((await api("undoCustomStudy", { ticket: "invalid" })).status, 400);
    for (const input of [
      { mode: "notes", ids: [] },
      { mode: "cards", ids: [] },
      { mode: "collection", ids: [1] },
    ])
      assert.equal((await api("replaceScope", input)).status, 400);
    assert.equal((await api("replaceNotes", { ticket: "bad" })).status, 400);
    assert.equal((await api("undoReplaceNotes", { ticket: "bad" })).status, 400);
    const limits = await (await api("deckLimits", { deckId: 1 })).json();
    const daily = { ticket: limits.ticket, overrides: limits.overrides };
    for (const preset of [null, {}, { new: -1 }, { review: true }, { unknown: 3 }]) {
      assert.equal((await api("saveDeckLimits", { ...daily, preset })).status, 400);
    }
    assert.equal((await api("saveDeckLimits", { ...daily, preset: { new: 7 } })).status, 200);
    const revised = await (await api("deckLimits", { deckId: 1 })).json();
    assert.equal(revised.presetNew, 7);
    assert.equal(revised.presetReview, limits.presetReview);
    assert.equal((await api("organizeDeckOptions", { deckId: 0 })).status, 400);
    assert.equal(
      (await api("organizeDeck", { ticket: "abc", name: "Nested", parentId: null, parentPath: "" }))
        .status,
      400,
    );
    assert.equal((await api("undoOrganizeDeck", { ticket: "bad" })).status, 400);
    assert.equal((await api("scheduleScope", { cardIds: [] })).status, 400);
    for (const input of [
      { mode: "cards", ids: [] },
      { mode: "notes", ids: ["1"] },
      { mode: "unknown", ids: [1] },
    ]) {
      assert.equal((await api("previewDeleteNotes", input)).status, 400);
    }
    assert.equal((await api("deleteNotes", { ids: [1] })).status, 400);
    assert.equal((await api("undoDeleteNotes", { ticket: "bad" })).status, 400);
    const ticket = "a".repeat(32);
    for (const change of [
      { action: "grade", rating: "None" },
      { action: "due", days: "" },
      { action: "reset", restorePosition: "true", resetCounts: true },
      { action: "reposition", start: -1, step: 1, random: false, shift: true },
    ]) {
      assert.equal((await api("scheduleCards", { ticket, change })).status, 400);
    }
    assert.equal((await api("undoSchedule", { ticket: "invalid" })).status, 400);
    const catalog = await (await api("typeCatalog", {})).json();
    const basic = catalog.find((type: { id: number }) => type.id === modelId);
    assert.equal(basic.templates[0].name, "Card 1");
    assert.equal((await api("cloneType", { modelId: "bad", name: "Custom" })).status, 400);
    const clone = await (await api("cloneType", { modelId, name: "Custom" })).json();
    assert.ok(clone.id > 0 && clone.id !== modelId);
    assert.equal((await api("cloneType", { modelId, name: "Custom" })).status, 400);
    const copiedLayout = await (await api("templateLayout", { modelId: clone.id })).json();
    const structural = {
      ...copiedLayout,
      modelId: clone.id,
      templateOrder: [0, null],
      templates: [
        copiedLayout.templates[0],
        { name: "Answer first", front: "{{Back}}", back: "{{Front}}" },
      ],
    };
    assert.equal(
      (await api("saveLayout", { ...structural, templateOrder: ["0", null] })).status,
      400,
    );
    assert.equal((await api("saveLayout", structural)).status, 200);
    const expanded = await (await api("templateLayout", { modelId: clone.id })).json();
    assert.deepEqual(expanded.cardCounts, [0, 0]);
    const removal = {
      ...expanded,
      modelId: clone.id,
      templateOrder: [1],
      templates: expanded.templates.slice(1),
    };
    assert.equal((await api("saveLayout", removal)).status, 400);
    assert.equal(
      (await api("saveLayout", { ...removal, confirmedRemovalCounts: [0] })).status,
      200,
    );
    const frame = await (await api("templateFrame", {})).json();
    assert.notEqual(new URL(frame).origin, url.origin);
    assert.match(await (await fetch(frame)).text(), /reviewer\.js/);
    const def = await (await api("fieldDefinition", { modelId })).json();
    assert.equal((await api("saveFields", { ...def, sortIndex: def.fields.length })).status, 400);
    const renamed = def.fields.map((field: { name: string }, i: number) =>
      i ? field : { ...field, name: "Question" },
    );
    assert.equal((await api("saveFields", { ...def, fields: renamed })).status, 200);
    assert.equal((await api("saveFields", def)).status, 400);
    const updated = await (await api("fieldDefinition", { modelId })).json();
    assert.equal(updated.fields[0].name, "Question");
    const media = url.origin + "/note-media?name=voice.wav";
    assert.equal((await fetch(media)).status, 403);
    assert.equal((await api("importAV", { path: "voice.wav", name: "voice.wav" })).status, 400);
    assert.equal((await api("locateAV", { name: "voice.wav" })).status, 400);
    const result = await (await api("library", {})).json();
    assert.deepEqual(result.decks.map((d: { name: string }) => d.name).sort(), ["Moons", "Space"]);
    assert.equal(result.desktop, false);
  } finally {
    server.close();
    engine.close();
    await engine.closed;
    await rm(directory, { recursive: true, force: true });
  }
});
