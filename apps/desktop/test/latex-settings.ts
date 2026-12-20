import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { verifyQuitGuard } from "./verify-quit-guard.ts";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { chooseOption } from "./choose-option.ts";
import {
  createFormulaProfile,
  storedFormulaSettings,
} from "../../../packages/collection/test/fixtures/latex-settings.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-formulas-"));
try {
  const path = join(profile, "User 1", "collection.anki2");
  const seed = createFormulaProfile(path);
  const original = storedFormulaSettings(path, seed.modelId);
  const edited = {
    latexPre: original.latexPre + "\n% Geometry",
    latexPost: "% End geometry\n" + original.latexPost,
    latexsvg: true,
  };
  const collection = await openAnkiCollection(path);
  try {
    assert.ok((await collection.renderCard(seed.cardId, "question")).html.includes(seed.png));
  } finally {
    await collection.close();
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    await page.setViewportSize({ width: 1360, height: 800 });
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Note types").click();
    const entry = page.locator('[id="type-' + seed.modelId + '--1"]');
    await entry.click();
    async function settings() {
      await button("Note type actions").click();
      await page.getByRole("menuitem", { name: "LaTeX settings" }).click();
    }
    await settings();
    const dialog = page.getByRole("dialog", { name: "LaTeX settings", exact: true });
    const header = dialog.getByRole("textbox", { name: "Document header" });
    const footer = dialog.getByRole("textbox", { name: "Document footer" });
    await header.waitFor();
    assert.equal(await header.inputValue(), original.latexPre);
    assert.equal(await button("Save changes").isDisabled(), true);
    await header.fill("Discard me");
    await verifyQuitGuard(page, app, "LaTeX settings");
    assert.equal(await header.inputValue(), "Discard me");
    await button("Cancel").click();
    await settings();
    await header.waitFor();
    assert.equal(await header.inputValue(), original.latexPre);
    await header.fill(edited.latexPre);
    await footer.fill(edited.latexPost);
    await chooseOption(dialog.getByRole("combobox", { name: "Image format" }), { label: "SVG" });
    const out = process.env.ORBIT_SCREENSHOT_DIR;
    if (out) {
      await mkdir(out, { recursive: true });
      await page.screenshot({ path: join(out, "latex-settings-wide.png"), animations: "disabled" });
    }
    await page.setViewportSize({ width: 390, height: 730 });
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    if (out)
      await page.screenshot({ path: join(out, "latex-settings-390.png"), animations: "disabled" });
    await button("Save changes").click();
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await app.close();
  }
  const stored = storedFormulaSettings(path, seed.modelId);
  assert.equal(stored.latexPre, edited.latexPre);
  assert.equal(stored.latexPost, edited.latexPost);
  assert.equal(stored.latexsvg, true);
  const deckPackage = join(profile, "geometry.apkg");
  const reopened = await openAnkiCollection(path);
  try {
    const face = await reopened.renderCard(seed.cardId, "question");
    assert.ok(face.html.includes(seed.svg));
    assert.doesNotMatch(face.html, /generation is disabled/);
    assert.equal(await reopened.exportPackage(deckPackage, { deckId: 1 }), 1);
  } finally {
    await reopened.close();
  }
  const importedPath = join(profile, "imported.anki2");
  const imported = await openAnkiCollection(importedPath, { create: true });
  let importedTypeId: number;
  try {
    assert.equal((await imported.importPackage(deckPackage)).added, 1);
    const [id] = await imported.findNotes("");
    const note = await imported.getNote(id);
    importedTypeId = note.noteTypeId;
    assert.ok((await imported.readMedia(seed.svg)).length);
    assert.ok((await imported.renderCard(note.cardIds[0], "question")).html.includes(seed.svg));
  } finally {
    await imported.close();
  }
  const settings = storedFormulaSettings(importedPath, importedTypeId);
  assert.equal(settings.latexPre, edited.latexPre);
  assert.equal(settings.latexPost, edited.latexPost);
  assert.equal(settings.latexsvg, true);
  console.log(
    "Packaged LaTeX settings passed for discard, compact save, exact native strings and cached PNG/SVG rendering, and deck-package round trip.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
