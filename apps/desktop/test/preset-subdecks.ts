import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
const profile = await mkdtemp(join(tmpdir(), "orbit-preset-subdecks-"));
try {
  await mkdir(join(profile, "User 1"), { recursive: true });
  const database = join(profile, "User 1", "collection.anki2");
  const children: number[] = [];
  {
    using core = openCollection(database, { create: true });
    const api = presetCommands(core);
    for (const name of ["Default::Astronomy", "Default::Astronomy::Stars"]) {
      const deck = core.invoke<{ name: string }>("NewDeck");
      deck.name = name;
      const id = Number(core.invoke<{ id: string }>("AddDeck", deck).id);
      children.push(id);
      const v = api.deckPresets({ deckId: id });
      api.saveDeckPreset({ ticket: v.ticket, presetId: v.assigned, changes: {}, copyName: name });
    }
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await page.getByRole("button", { name: "Default", exact: true }).click();
    await page.getByRole("button", { name: "Deck options", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Deck options", exact: true });
    const save = dialog.getByRole("button", { name: "Save changes", exact: true });
    assert.equal(await save.isDisabled(), true);
    const checkbox = dialog.getByRole("checkbox", { name: "Apply to 2 subdecks", exact: true });
    await checkbox.check();
    await dialog.getByRole("button", { name: "Affected subdecks", exact: true }).click();
    await dialog.getByText("Default::Astronomy::Stars", { exact: true }).waitFor();
    assert.equal(await save.isDisabled(), false);
    await checkbox.uncheck();
    assert.equal(await save.isDisabled(), true);
    await checkbox.check();
    const out = process.env.ORBIT_SCREENSHOT_DIR;
    if (out) {
      await mkdir(out, { recursive: true });
      await page.screenshot({
        path: join(out, "apply-subdecks.png"),
        animations: "disabled",
        scale: "css",
      });
    }
    await save.click();
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await app.close();
  }
  using core = openCollection(database);
  const api = presetCommands(core);
  const parent = api.deckPresets({ deckId: 1 });
  for (const deckId of children)
    assert.equal(api.deckPresets({ deckId }).assigned, parent.assigned);
  console.log(
    "Verified explicit subdeck selection, affected-deck list, cancel selection, save and native assignment readback.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
