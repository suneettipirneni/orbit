import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { seedBrowserAppearance } from "../../../packages/collection/test/fixtures/browser-appearance.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-delete-type-"));
try {
  const path = join(profile, "User 1", "collection.anki2");
  const { reverse, normal } = seedBrowserAppearance(path);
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
    const name = "Basic (and reversed card)";
    const entry = page.locator("button[id^='type-']").filter({ hasText: name }).first();
    await button("Note types").click();
    await entry.click();
    await button("Note type actions").click();
    await page.getByRole("menuitem", { name: "Delete note type" }).click();
    const dialog = page.getByRole("alertdialog", { name: "Delete " + name + "?" });
    await dialog.getByText(/1 note and 2 cards from your collection/).waitFor();
    const out = process.env.ORBIT_SCREENSHOT_DIR;
    if (out) {
      await mkdir(out, { recursive: true });
      await page.screenshot({ path: join(out, "delete-type-wide.png"), animations: "disabled" });
    }
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await entry.waitFor();
    await page.setViewportSize({ width: 390, height: 730 });
    await entry.click();
    await button("Note type actions").click();
    await page.getByRole("menuitem", { name: "Delete note type" }).click();
    await dialog.getByText(/1 note and 2 cards from your collection/).waitFor();
    if (out)
      await page.screenshot({ path: join(out, "delete-type-390.png"), animations: "disabled" });
    await dialog.getByRole("button", { name: "Delete note type" }).click();
    await entry.waitFor({ state: "hidden" });
    await button("Undo").click();
    await entry.waitFor();
  } finally {
    await app.close();
  }
  const collection = await openAnkiCollection(path);
  try {
    const restored = await collection.getNote(reverse.noteId);
    assert.equal(restored.fields.Back, "Sky");
    assert.deepEqual(restored.cardIds, reverse.cards);
    assert.equal((await collection.getNote(normal.noteId)).fields.Front, "North");
  } finally {
    await collection.close();
  }
  console.log(
    "Packaged note-type deletion passed for cancel, impact counts, compact confirmation, undo and persisted notes.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
