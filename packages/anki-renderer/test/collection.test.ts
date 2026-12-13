import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  openAnkiCollection,
  inspectAnkiPackage,
  unpackCollectionPackage,
} from "../src/node/index.ts";

test("Node can author, search, render, update, reopen, export and import a real Anki collection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-card-node-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "source.anki2");
  await assert.rejects(openAnkiCollection(path));
  const col = await openAnkiCollection(path, { create: true });
  t.after(() => col.close());
  await assert.rejects(openAnkiCollection(path), /already open|database is locked/i);
  const deckId = await col.createDeck("Languages::Japanese");
  const model = await col.createNoteType({
    name: "Reading practice",
    kind: "standard",
    fields: ["Expression", "Meaning", "Reading"],
    templates: [
      {
        name: "Read",
        question:
          "{{text:Expression}}{{#Reading}} ({{Reading}}){{/Reading}}{{^Reading}} — no reading{{/Reading}}",
        answer: "{{FrontSide}}<hr id=answer>{{Meaning}} {{Tags}} {{Subdeck}}",
      },
      { name: "Reverse", question: "{{Meaning}}", answer: "{{Expression}}" },
    ],
    css: ".card { color: midnightblue }",
  });
  const media = await col.writeMedia("pronounce.mp3", Buffer.from("audio fixture"));
  const image = await col.writeMedia("reading.png", Buffer.from("media fixture"));
  let note = await col.addNote({
    noteTypeId: model,
    deckId,
    fields: {
      Expression: "<b>星</b>",
      Reading: "ほし",
      Meaning: `Star [sound:${media}]<img src="${image}">`,
    },
    tags: ["space"],
  });
  assert.equal(note.cardIds.length, 2);
  const front = await col.renderCard(note.cardIds[0], "question");
  assert.match(front.html, /星 \(ほし\)/);
  assert.doesNotMatch(front.html, /<b>星/);
  const back = await col.renderCard(note.cardIds[0], "answer");
  assert.match(back.html, /星 \(ほし\)<hr id=answer>Star/);
  assert.match(back.html, /space Japanese/);
  assert.match(back.html, /play:a:0/);
  assert.deepEqual(back.audio.answer, [{ kind: "file", filename: media }]);
  assert.match((await col.renderCard(note.cardIds[1], "question")).html, /Star/);
  assert.deepEqual(await col.findNotes("deck:Languages tag:space"), [note.id]);
  assert.deepEqual(new Set(await col.findCards("deck:Languages tag:space")), new Set(note.cardIds));
  const preview = await col.previewNote(
    { noteTypeId: model, fields: { Expression: "空", Meaning: "Sky" } },
    "question",
  );
  assert.match(preview.html, /空 — no reading/);
  assert.equal(
    (await col.findNotes("")).length,
    1,
    "unsaved previews must not generate collection rows",
  );
  note = await col.updateNote(note.id, { fields: { Reading: "" }, tags: ["sky"] });
  assert.match((await col.renderCard(note.cardIds[0], "question")).html, /星 — no reading/);
  await assert.rejects(
    col.updateNote(note.id, { fields: { Expression: "lost", Unknown: "reject" } }),
    /Unknown note field/,
  );
  assert.equal((await col.getNote(note.id)).fields.Expression, "<b>星</b>");
  await col.close();
  await col.close();
  await assert.rejects(col.findNotes(""), /closed|closing/);

  const reopened = await openAnkiCollection(path);
  t.after(() => reopened.close());
  assert.deepEqual(await reopened.getNote(note.id), note);
  await reopened.updateTemplates(model, {
    css: ".card { color: navy }",
    templates: [{ ordinal: 1, question: "Reverse: {{Meaning}}" }],
  });
  assert.equal((await reopened.noteTypes()).find((type) => type.id === model)?.templates.length, 2);
  assert.match((await reopened.renderCard(note.cardIds[1], "question")).html, /Reverse: Star/);
  const apkg = join(dir, "practice.apkg");
  assert.equal(await reopened.exportPackage(apkg, { deckId }), 1);
  const summary = await inspectAnkiPackage(apkg);
  assert.equal(summary.version, 3);
  assert.equal(summary.counts.notes, 1);
  assert.equal(summary.counts.cards, 2);
  assert.equal(summary.mediaFiles, 2);
  const legacy = join(dir, "compatible.apkg");
  await reopened.exportPackage(legacy, { deckId, legacy: true });
  const old = await inspectAnkiPackage(legacy);
  assert.equal(old.version, 2);
  assert.equal(old.counts.notes, 1);
  assert.equal(old.counts.cards, 2);
  assert.equal(old.mediaFiles, 2);
  const before = await readFile(apkg);
  await assert.rejects(reopened.exportPackage(apkg, { deckId }), /exists/);
  assert.deepEqual(await readFile(apkg), before);
  const full = join(dir, "study.colpkg");
  await assert.rejects(reopened.exportPackage(full, { deckId }), /every deck/);
  const exportBeforeEdit = reopened.exportPackage(full);
  await reopened.updateNote(note.id, { fields: { Reading: "after snapshot" } });
  assert.equal(await exportBeforeEdit, 1);
  const extracted = await unpackCollectionPackage({
    packagePath: full,
    outputDirectory: join(dir, "full"),
  });
  const frozen = await openAnkiCollection(extracted.databasePath);
  try {
    assert.deepEqual(await frozen.getNote(note.id), note);
    assert.deepEqual(await frozen.readMedia(media), Buffer.from("audio fixture"));
  } finally {
    await frozen.close();
  }
  const exportBeforeClose = reopened.exportPackage(full, {
    overwrite: true,
    legacy: true,
    withMedia: false,
  });
  await reopened.close();
  assert.equal(await exportBeforeClose, 1);
  const replaced = await inspectAnkiPackage(full);
  assert.equal(replaced.version, 2);
  assert.equal(replaced.mediaFiles, 0);

  const destination = await openAnkiCollection(join(dir, "target.anki2"), { create: true });
  t.after(() => destination.close());
  assert.equal((await destination.importPackage(apkg)).added, 1);
  assert.equal((await destination.importPackage(apkg)).duplicates, 1);
  const ids = await destination.findNotes("deck:Languages tag:sky");
  assert.equal(ids.length, 1);
  const restored = await destination.getNote(ids[0]);
  assert.equal(restored.guid, note.guid);
  assert.deepEqual(restored.fields, note.fields);
  assert.equal(restored.cardIds.length, 2);
  assert.deepEqual(await destination.readMedia(image), Buffer.from("media fixture"));
  assert.deepEqual(await destination.readMedia(media), Buffer.from("audio fixture"));
  const types = await destination.noteTypes();
  assert.equal(types.find((x) => x.id === restored.noteTypeId)?.css, ".card { color: navy }");
});

const legacyBasicCss = `.card {
 font-family: arial;
 font-size: 20px;
 text-align: center;
 color: black;
 background-color: white;
}
`;

test("imported Basic and reversed cards use Orbit only with the default legacy layout", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-legacy-basic-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const col = await openAnkiCollection(join(dir, "collection.anki2"), { create: true });
  t.after(() => col.close());
  const divider = "{{FrontSide}}\n\n<hr id=answer>\n\n";
  const noteTypeId = await col.createNoteType({
    name: "Imported vocabulary",
    kind: "standard",
    fields: ["Front", "Back"],
    css: legacyBasicCss,
    templates: [
      { name: "Forward", question: "{{Front}}", answer: divider + "{{Back}}" },
      { name: "Reverse", question: "{{Back}}", answer: divider + "{{Front}}" },
    ],
  });
  const { cardIds } = await col.addNote({
    noteTypeId,
    deckId: 1,
    fields: { Front: "Velocity", Back: "Rate of change of position" },
  });
  assert.equal(cardIds.length, 2);
  for (const cardId of cardIds) {
    assert.deepEqual((await col.renderCard(cardId, "question")).stock, { kind: "basic" });
    assert.deepEqual((await col.renderCard(cardId, "answer")).stock, { kind: "basic" });
  }
  await col.updateTemplates(noteTypeId, { css: legacyBasicCss.replace("white", "ivory") });
  assert.equal((await col.renderCard(cardIds[0], "question")).stock, null);
  await col.updateTemplates(noteTypeId, {
    css: legacyBasicCss,
    templates: [{ ordinal: 1, question: "<b>{{Back}}</b>" }],
  });
  assert.equal((await col.renderCard(cardIds[1], "answer")).stock, null);
});

test("legacy cloze cards use Orbit until the author customizes the layout or styling", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-legacy-cloze-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const col = await openAnkiCollection(join(dir, "collection.anki2"), { create: true });
  t.after(() => col.close());
  const css = `${legacyBasicCss}

.cloze {
 font-weight: bold;
 color: blue;
}`;
  const question = "{{cloze:Text}}";
  const answer = "{{cloze:Text}}<br>\n{{Extra}}";
  const noteTypeId = await col.createNoteType({
    name: "Cloze+",
    kind: "cloze",
    fields: ["Text", "Extra"],
    css,
    templates: [{ name: "Cloze", question, answer }],
  });
  const extra = "Units of force 🌍";
  const { cardIds } = await col.addNote({
    noteTypeId,
    deckId: 1,
    fields: { Text: "Force is {{c1::mass}} times {{c2::acceleration}}.", Extra: extra },
  });
  for (const cardId of cardIds) {
    assert.deepEqual((await col.renderCard(cardId, "question")).stock, { kind: "cloze" });
    assert.deepEqual((await col.renderCard(cardId, "answer")).stock, {
      kind: "cloze",
      extraLength: extra.length,
    });
  }
  await col.updateTemplates(noteTypeId, { css: css.replace("blue", "orange") });
  assert.equal((await col.renderCard(cardIds[0], "question")).stock, null);
  await col.updateTemplates(noteTypeId, {
    css,
    templates: [{ ordinal: 0, answer: `<section>${answer}</section>` }],
  });
  assert.equal((await col.renderCard(cardIds[0], "answer")).stock, null);
});

test("stock note types and native filters respect reverse, grouped cloze, type comparison and AV sides", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-card-filters-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const col = await openAnkiCollection(join(dir, "collection.anki2"), { create: true });
  t.after(() => col.close());
  const models = await col.noteTypes();
  const id = (name: string) => models.find((x) => x.name === name)!.id;
  const optional = await col.addNote({
    noteTypeId: id("Basic (optional reversed card)"),
    deckId: 1,
    fields: { Front: "A", Back: "B" },
  });
  assert.equal(optional.cardIds.length, 1);
  assert.equal(
    (await col.updateNote(optional.id, { fields: { "Add Reverse": "yes" } })).cardIds.length,
    2,
  );
  const cloze = await col.addNote({
    noteTypeId: id("Cloze"),
    deckId: 1,
    fields: { Text: "{{c1::Mars::planet}} and {{c1::Jupiter}} orbit the {{c2::Sun}}." },
  });
  assert.equal(cloze.cardIds.length, 2);
  const first = await col.renderCard(cloze.cardIds[0], "question");
  assert.match(first.html, /\[planet\]/);
  assert.match(first.html, /Sun/);
  assert.match((await col.renderCard(cloze.cardIds[1], "answer")).html, /cloze[^>]*>Sun/);
  const typed = await col.addNote({
    noteTypeId: id("Basic (type in the answer)"),
    deckId: 1,
    fields: { Front: "Capital of Italy", Back: "Rome" },
  });
  assert.match((await col.renderCard(typed.cardIds[0], "question")).html, /id=typeans/);
  assert.match(
    (await col.renderCard(typed.cardIds[0], "answer", { typedAnswer: "Rope" })).html,
    /typeBad/,
  );
  assert.match(
    (await col.renderCard(typed.cardIds[0], "answer", { typedAnswer: "Rome" })).html,
    /typeGood/,
  );
  const filtered = await col.createNoteType({
    name: "Pronunciation",
    kind: "standard",
    fields: ["Word"],
    css: "",
    templates: [
      {
        name: "Listen",
        question: "{{Word}} {{tts en_US speed=1.2:Word}}",
        answer: "{{FrontSide}}",
      },
    ],
  });
  const tts = await col.addNote({ deckId: 1, noteTypeId: filtered, fields: { Word: "planet" } });
  const answer = await col.renderCard(tts.cardIds[0], "answer");
  assert.match(answer.html, /play:q:0/);
  assert.equal(answer.audio.question[0].kind, "tts");
  assert.equal(answer.audio.answer.length, 0);
  const typedCloze = await col.createNoteType({
    name: "Typed deletion",
    kind: "cloze",
    fields: ["Text"],
    css: "",
    templates: [
      {
        name: "Cloze",
        question: "{{cloze:Text}} {{type:cloze:Text}}",
        answer: "{{cloze:Text}} {{type:cloze:Text}}",
      },
    ],
  });
  const grouped = await col.addNote({
    deckId: 1,
    noteTypeId: typedCloze,
    fields: { Text: "A {{c1::star::object}} emits {{c2::light}}." },
  });
  assert.match((await col.renderCard(grouped.cardIds[0], "question")).html, /id=typeans/);
  const typedClozeAnswer = await col.renderCard(grouped.cardIds[1], "answer", {
    typedAnswer: "light",
    night: true,
  });
  assert.match(typedClozeAnswer.html, /typeGood[^>]*>light/);
  assert.match(typedClozeAnswer.bodyClass, /card2 .*nightMode/);
  const legacyFile = join(dir, "legacy.apkg");
  await col.exportPackage(legacyFile, { legacy: true, withScheduling: true });
  const legacy = await openAnkiCollection(join(dir, "legacy.anki2"), { create: true });
  t.after(() => legacy.close());
  assert.equal((await legacy.importPackage(legacyFile, { withScheduling: true })).added, 5);
  assert.equal((await legacy.findCards("")).length, (await col.findCards("")).length);
});
