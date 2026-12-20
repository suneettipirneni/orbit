import vectors from "../assets/cover-vectors.json" with { type: "json" };
import assert from "node:assert/strict";
import test from "node:test";
import { coverSymbols, coverTones, coverScenes, defaultDeckArt } from "@orbit/contracts";
import { compactCoverTone, coverColors, palette } from "../src/cover-art.ts";

test("native covers use the root palette and explicit colors survive renames", () => {
  const { cover, horizon } = palette.rose;
  assert.deepEqual(coverColors("Science::Optics"), [cover, horizon]);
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
});

test("native artwork includes every cover symbol and scene", () => {
  for (const symbol of coverSymbols) assert.ok(vectors.icons[symbol]);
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
