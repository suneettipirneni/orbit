import vectors from "../assets/cover-vectors.json" with { type: "json" };
import assert from "node:assert/strict";
import test from "node:test";
import {
  coverSymbols,
  coverTones,
  coverScenes,
  coverOptions,
  coverGroups,
  defaultDeckArt,
} from "../../../packages/contracts/src/deck-art.ts";
import { itemColor } from "../../web/src/lib/item-color.ts";
import { compactCoverTone, coverColors, defaultTone } from "../src/cover-art.ts";

test("iOS and web agree on default deck colors, while explicit colors survive renames", () => {
  const cases = {
    Math: "teal",
    "Science::Optics": "rose",
    日本語: "teal",
    Café: "amber",
    "Cafe\u0301::Vocab": "amber",
    "🌍": "iris",
  };
  for (const [name, expected] of Object.entries(cases)) {
    assert.equal(defaultTone(name), expected);
    assert.equal(itemColor(name), expected);
  }
  assert.equal(
    new Set(
      coverTones.map((tone) => {
        const art = { tone, scene: "forest", symbol: "physics", lettering: "serif" } as const;
        assert.deepEqual(coverColors("Science::Optics", art), coverColors("Light", art));
        return coverColors("Light", art)[0];
      }),
    ).size,
    coverTones.length,
  );
  for (const symbol of coverSymbols) assert.ok(vectors.icons[symbol]);
});

test("every wizard option previews exactly one change and has native artwork", () => {
  const art = defaultDeckArt("iris");
  for (const group of coverGroups) {
    const options = coverOptions(group, art);
    assert.deepEqual(
      options.filter((o) => o.selected).map((o) => o.option),
      [art],
    );
    for (const { option, choice } of options)
      assert.deepEqual(option, { ...art, [group.field]: choice });
  }
  for (const name of coverScenes) {
    const { large, printed, small, smallPrinted } = vectors.scenes[name];
    for (const svg of [large, printed, small, smallPrinted]) {
      assert.equal(typeof svg, "string");
      for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g))
        assert.ok(svg.includes('id="' + id + '"'), name);
      for (const [, key] of svg.matchAll(/var\(--([a-z-]+)\)/g))
        assert.ok(key in vectors.palette.iris, key);
    }
  }
});

test("compact plates preserve scene and symbol overrides and skip the cover editor", () => {
  for (const tone of coverTones) {
    const art = defaultDeckArt(tone);
    assert.equal(compactCoverTone(art, 15, false), tone);
    assert.equal(compactCoverTone(art, 36, false), tone);
    assert.equal(compactCoverTone(art, 37, false), undefined);
    assert.equal(compactCoverTone(art, 36, true), undefined);
    assert.equal(compactCoverTone({ ...art, symbol: "book" }, 15, false), undefined);
    for (const scene of coverScenes) {
      if (scene !== art.scene)
        assert.equal(compactCoverTone({ ...art, scene }, 15, false), undefined);
    }
  }
});
