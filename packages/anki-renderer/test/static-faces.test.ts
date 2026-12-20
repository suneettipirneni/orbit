import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { openCollection } from "@orbit/anki-core";

async function fixture(
  t: TestContext,
  name: string,
  question: string,
  answer: string,
  fields: string[],
) {
  const dir = await mkdtemp(join(tmpdir(), "orbit-static-"));
  const core = openCollection(join(dir, "test.anki2"), { create: true, language: "en-US" });
  t.after(async () => {
    core.close();
    await rm(dir, { recursive: true, force: true });
  });
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: name });
  const { json } = core.invoke<{ json: string }>("GetNotetypeLegacy", { ntid });
  const model = JSON.parse(Buffer.from(json, "base64").toString());
  Object.assign(model.tmpls[0], { qfmt: question, afmt: answer });
  core.invoke("UpdateNotetypeLegacy", {
    json: Buffer.from(JSON.stringify(model)).toString("base64"),
  });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = fields;
  core.invoke("AddNote", { note, deckId: 1 });
  return core.query("SELECT id FROM cards ORDER BY ord").map(
    ([id]) =>
      core.invoke<{ face: { front: string; back: string } }>("OrbitStudy", {
        action: "detail",
        id: String(id),
      }).face,
  );
}

test("static study faces preserve hints, subject context, grouped clozes and answer media", async (t) => {
  const faces = await fixture(
    t,
    "Cloze",
    `<div id="cloze-original" hidden="">{{Text}}</div>
<div id="cloze-anki-rendered" hidden="">{{cloze:Text}}</div>
<div id="cloze-subjects" hidden="">1</div>
<div id="cloze-js-rendered"></div><script>render()</script>`,
    `<div hidden>{{cloze:Text}}</div>{{FrontSide}}<span id="showAllClozesButton"></span>{{Back Extra}}`,
    [
      "[[r::{{c1::Star}}]] {{c2::<b>red</b>::color}} {{c3::large}} {{c4::}}",
      '<img src="diagram.png">',
    ],
  );
  assert.equal(faces.length, 4);
  assert.match(faces[1].front, /Star .*\[color\].*large/);
  assert.doesNotMatch(faces[1].front, /red|diagram|script|\[\[r/);
  assert.match(faces[1].back, /<b>red<\/b>.*diagram.png/);
  assert.match(faces[3].front, /Star .*\[color\].*\[\.\.\.\]/);
  assert.doesNotMatch(faces[3].front, /red|large/);
  assert.match(faces[3].back, /Star .*red.*large/);
});

test("enhanced image masks keep the correct side and control the original's height", async (t) => {
  const [face] = await fixture(
    t,
    "Basic",
    '<div id="io-wrapper"><div id="io-overlay">{{Front}}</div><div id="io-original"><img src="source.jpg"></div></div><script>loaded()</script>',
    '<div id="io-wrapper"><div id="io-overlay">{{Back}}</div><div id="io-original"><img src="source.jpg"></div></div>',
    ['<img src="q.svg">', '<img src="a.svg">'],
  );
  assert.match(face.front, /position:absolute.*visibility:visible/);
  assert.match(face.front, /q.svg.*source.jpg/);
  assert.doesNotMatch(face.front, /a\.svg|<script/);
  assert.match(face.back, /a.svg.*source.jpg/);
});

test("rectangular occlusions scale with the diagram on both sides", async (t) => {
  const template =
    '<div style="display: none">{{cloze:Text}}</div><div id="image-occlusion-container"><img src="map.jpg"><canvas id="image-occlusion-canvas"></canvas></div>';
  const [face] = await fixture(t, "Cloze", template, template, [
    "{{c1::image-occlusion:rect:left=.:top=.25:width=.125:height=.1:oi=1}}",
    "",
  ]);
  assert.match(face.front, /left:0%;top:25%;width:12.5%;height:10%;background:#ff8e8e/);
  assert.doesNotMatch(face.front, /canvas/);
  assert.match(face.back, /map.jpg.*background:#6c94/);
});

test("only the recognized width slider opts static cards into the mobile reading layout", async (t) => {
  const slider = `<div class="slidecontainer"><input type="range" id="myRange"></div><script>slider.oninput = () => document.querySelector('.card')</script>`;
  const [face] = await fixture(t, "Basic", slider + "{{Front}}", slider + "{{Back}}", [
    "Prompt",
    "Explanation",
  ]);
  assert.match(face.front, /^<div data-orbit-study="question">.*Prompt/);
  assert.match(face.back, /^<div data-orbit-study="answer">.*Explanation/);
  assert.doesNotMatch(face.front, /input|script/);
  const [custom] = await fixture(
    t,
    "Basic",
    '<input type="range" id="myRange">{{Front}}',
    "{{Back}}",
    ["Other", "Template"],
  );
  assert.doesNotMatch(custom.front, /data-orbit-study/);
  assert.match(custom.front, /input/);
});
