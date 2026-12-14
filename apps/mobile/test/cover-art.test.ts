import assert from "node:assert/strict";
import test from "node:test";
import { coverSymbols, coverTones } from "../../../packages/contracts/src/deck-art.ts";
import { itemColor } from "../../web/src/lib/item-color.ts";
import { coverColors, defaultTone, symbols } from "../src/cover-art.ts";

test("iOS and web agree on default deck colors, while explicit colors survive renames", () => {
  for (const name of ["Math", "Science::Optics", "日本語", "Café", "Cafe\u0301::Vocab", "🌍"]) {
    assert.equal(defaultTone(name), itemColor(name));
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
  for (const symbol of coverSymbols) assert.equal(Boolean(symbols[symbol]), symbol !== "none");
});
