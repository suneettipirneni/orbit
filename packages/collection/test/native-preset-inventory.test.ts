import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openCollection } from "@orbit/anki-core";
import {
  presetChoices,
  numericRanges,
  multiplierRanges,
  durationRanges,
  type PresetKey,
} from "@orbit/contracts";
import { presetCommands } from "../src/native/decks/presets.ts";

test("every exposed preset enum and numeric boundary survives the native settings transaction", async () => {
  const dir = await mkdtemp(join(tmpdir(), "orbit-preset-inventory-"));
  const core = openCollection(join(dir, "collection.anki2"), { create: true });
  try {
    const api = presetCommands(core);
    const view = () => api.deckPresets({ deckId: 1 });
    const save = (key: string, value: unknown) => {
      const state = view();
      api.saveDeckPreset({
        ticket: state.ticket,
        presetId: state.assigned,
        changes: { [key]: value },
      });
    };
    const settings = () => view().presets.find((p) => p.id === view().assigned)!.settings;
    const initial = settings();
    for (const [key, choices] of Object.entries(presetChoices)) {
      assert.ok(
        choices.some((c) => c.value === initial[key as PresetKey]),
        `${key} default missing from choices`,
      );
      for (const { value } of choices) {
        save(key, value);
        assert.equal(settings()[key as PresetKey], value, key);
      }
      const before = settings();
      assert.throws(() => save(key, "INVALID_ENUM_VALUE"), /Check/, key);
      assert.deepEqual(settings(), before);
    }
    for (const [key, [min, max]] of Object.entries({
      ...numericRanges,
      ...multiplierRanges,
      ...durationRanges,
    })) {
      assert.ok(
        Number(initial[key as PresetKey]) >= min && Number(initial[key as PresetKey]) <= max,
        `${key} native default outside range`,
      );
      for (const value of [min, max]) {
        save(key, value);
        assert.ok(
          Math.abs(Number(settings()[key as PresetKey]) - value) < 0.00001,
          `${key} boundary ${value} changed`,
        );
      }
      const before = settings();
      for (const invalid of [min - 1, max + 1, NaN, Infinity])
        assert.throws(() => save(key, invalid), /Check/, `${key} accepted ${invalid}`);
      assert.deepEqual(settings(), before);
    }
  } finally {
    core.close();
    await rm(dir, { recursive: true, force: true });
  }
});
