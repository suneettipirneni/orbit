import assert from "node:assert/strict";
import test from "node:test";
import { templateFiles } from "../src/node/package/template-files.ts";

function compile(name: string) {
  return templateFiles({
    flds: [{ name: "Country" }, { name: "City" }],
    tmpls: [{ qfmt: `<img src="${name}">`, afmt: `[sound:${name}]` }],
  }).get(name);
}

test("a compiled filename reads adjacent and repeated fields from the current note", () => {
  const resolve = compile("_map-{{Country}}{{text:City}}-{{Country}}.png");
  assert.ok(resolve);
  assert.equal(resolve(["US", "<b>Portland</b>"]), "_map-USPortland-US.png");
  assert.equal(resolve(["CA", "A&amp;B"]), "_map-CAA&B-CA.png");
  assert.equal(resolve(["X".repeat(200), "Portland"]), "");
});

test("unsupported expressions cannot turn into partial file lookups", () => {
  for (const name of [
    "_map-{{Country}}-{{unknown:City}}.png",
    "_map-{{Country}}-{{Missing}}.png",
    "_map-{{Country}}-{{#City}}.png",
    "_map-{{Country}}-{{#City}}A{{/Country}}.png",
    "_map-{{Country}}-{{City.png",
    "_map-{{Country}}-{{City}}.CSS",
  ])
    assert.equal(compile(name), undefined, name);
});

test("nested conditions follow Anki's empty field rules for each filename", () => {
  const resolve = compile(
    "_map-{{#Country}}{{Country}}{{#City}}-{{City}}{{/City}}{{/Country}}{{^Country}}world{{/Country}}.png",
  );
  assert.ok(resolve);
  assert.equal(resolve(["CA", "Ottawa"]), "_map-CA-Ottawa.png");
  assert.equal(resolve(["CA", "<div><br></div>"]), "_map-CA.png");
  assert.equal(resolve(["  ", "Ottawa"]), "_map-world.png");
});

test("a hidden reference does not export its file unless another visible face needs it", () => {
  const name = "_photo-{{City}}.jpg";
  const files = templateFiles({
    flds: [{ name: "Country" }, { name: "City" }],
    tmpls: [
      {
        qfmt: `{{#Country}}<img src="${name}">{{/Country}}`,
        afmt: `{{#Country}}{{^City}}[sound:${name}]{{/City}}{{/Country}}`,
        bqfmt: `{{^City}}<img src="${name}">{{/City}}`,
      },
    ],
  });
  const resolve = files.get(name)!;
  assert.equal(resolve(["", "Portland"]), "");
  assert.equal(resolve(["US", "Portland"]), "_photo-Portland.jpg");
  assert.equal(resolve(["", ""]), "_photo-.jpg");
});
