import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { renderBrowserFaces } from "../src/node/faces/browser.ts";
import { renderFace, renderFaces } from "../src/node/faces/index.ts";

test("browser templates, playback settings and cached classic LaTeX use the active collection", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-native-face-"));
  const core = openCollection(join(dir, "test.anki2"), { create: true, language: "en-US" });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const modelId = core
    .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
    .entries.find((x) => x.name === "Basic")!.id;
  const encoded = core.invoke<{ json: string }>("GetNotetypeLegacy", { ntid: modelId });
  const model = JSON.parse(Buffer.from(encoded.json, "base64").toString("utf8"));
  // Custom templates retain Anki's image output and generation warning.
  model.css += "\n.card { font-size: 22px; }";
  model.tmpls[0].bqfmt = "Browser {{Front}}";
  model.tmpls[0].bafmt = "{{FrontSide}} | browser {{Back}}";
  core.invoke("UpdateNotetypeLegacy", {
    json: Buffer.from(JSON.stringify(model)).toString("base64"),
  });
  const note = core.invoke<{ notetypeId: string; fields: string[] }>("NewNote", { ntid: modelId });
  note.fields = ["one [sound:one.mp3]", "[$]x[/$]"];
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
  const cardId = Number(core.query("select id from cards where nid=?", [noteId])[0][0]);
  const browser = renderBrowserFaces(core, cardId);
  assert.equal(browser.question, "Browser one [anki:play:q:0]");
  assert.match(browser.answer, /^Browser one \[anki:play:q:0\] \| browser /);
  core.invoke("SetConfigBool", { key: "HIDE_AUDIO_PLAY_BUTTONS", value: true });
  core.invoke("SetConfigBool", { key: "RENDER_LATEX", value: false });
  const uncached = renderFace(core, { cardId, side: "answer" });
  assert.doesNotMatch(uncached.html, /replay-button|Browser/);
  assert.deepEqual(uncached.audio.question, [{ kind: "file", filename: "one.mp3" }]);
  assert.match(uncached.html, /LaTeX image generation is disabled/);
  const filename = /src="(latex-[a-z0-9]+\.png)"/.exec(uncached.html)?.[1];
  assert.ok(filename);
  core.invoke("AddMediaFile", {
    desiredName: filename,
    data: Buffer.from("cached").toString("base64"),
  });
  const cached = renderFace(core, { cardId, side: "answer" });
  assert.ok(cached.html.includes(filename));
  assert.doesNotMatch(cached.html, /generation is disabled/);

  const clozeId = core
    .invoke<{ entries: { id: string; name: string }[] }>("GetNotetypeNames")
    .entries.find((x) => x.name === "Cloze")!.id;
  const cloze = core.invoke<{ fields: string[] }>("NewNote", { ntid: clozeId });
  cloze.fields = ["{{c1::Variable}}", "Formula:<br>\n[$]x[/$]"];
  const added = core.invoke<{ noteId: string }>("AddNote", { note: cloze, deckId: 1 });
  const clozeCard = Number(core.query("select id from cards where nid=?", [added.noteId])[0][0]);
  const answer = renderFace(core, { cardId: clozeCard, side: "answer" });
  assert.ok(answer.stock?.extraLength);
  const extra = answer.html.slice(-answer.stock.extraLength);
  assert.ok(extra.startsWith("Formula:<br>\n"));
  assert.ok(extra.includes(filename));
});

test("malformed imported browser templates show Anki's localized error on both faces", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-invalid-browser-template-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true, language: "fr" });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const first = core.query("select id from notetypes order by id limit 1")[0][0];
  const encoded = core.invoke<{ json: string }>("GetNotetypeLegacy", { ntid: first });
  const model = JSON.parse(Buffer.from(encoded.json, "base64").toString("utf8"));
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid: first });
  note.fields = note.fields.map((_, idx) => "Field " + idx);
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
  const cardId = Number(core.query("select id from cards where nid=?", [noteId])[0][0]);
  model.tmpls[0].bqfmt = "{{#" + model.flds[0].name + "}}";
  core.invoke("UpdateNotetypeLegacy", {
    json: Buffer.from(JSON.stringify(model)).toString("base64"),
    skipChecks: true,
  });
  const browser = renderBrowserFaces(core, cardId);
  assert.match(browser.question, /template-syntax-error/);
  assert.equal(browser.answer, browser.question);
  assert.throws(
    () => core.invoke("RenderExistingCard", { cardId, browser: true, partialRender: true }),
    (error: Error) => error.message === browser.question,
  );
  assert.match(renderFace(core, { cardId, side: "question" }).html, /Field 0/);
  assert.throws(() => renderBrowserFaces(core, 0), { code: "ANKI_INVALID_INPUT" });
});

test("a single render pairs independent faces without revealing the back or precomputing typed answers or TeX", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-face-pair-"));
  const core = openCollection(join(dir, "test.anki2"), { create: true, language: "en-US" });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const models = core.invoke<{ entries: { id: string; name: string }[] }>(
    "GetNotetypeNames",
  ).entries;
  function add(name: string, fields: string[]) {
    const ntid = models.find((model) => model.name === name)!.id;
    const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = fields;
    const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: 1 });
    return Number(core.query("select id from cards where nid=?", [noteId])[0][0]);
  }
  for (const cardId of [
    add("Basic", ["question [sound:one.mp3]", "secret [sound:two.mp3]"]),
    add("Cloze", ["{{c1::secret}}", "explanation"]),
  ]) {
    const question = { cardId, side: "question" } as const;
    const spy = t.mock.method(core, "invoke");
    const pair = renderFaces(core, question, true);
    assert.equal(
      spy.mock.calls.filter(({ arguments: args }) => args[0] === "RenderExistingCard").length,
      1,
    );
    spy.mock.restore();
    assert.deepEqual(pair.face, renderFace(core, question));
    assert.deepEqual(pair.answer, renderFace(core, { cardId, side: "answer" }));
    assert.deepEqual(pair.face.audio.answer, []);
    assert.match(pair.answer!.html, /secret/);
  }
  for (const cardId of [
    add("Basic (type in the answer)", ["type", "secret"]),
    add("Basic", ["math", "[$]x[/$]"]),
  ]) {
    assert.equal(renderFaces(core, { cardId, side: "question" }, true).answer, undefined);
  }
});
