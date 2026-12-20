import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { verifyQuitGuard } from "./verify-quit-guard.ts";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { readTemplateLayout } from "@orbit/collection/note-type-editors";
import { seedBrowserAppearance } from "../../../packages/collection/test/fixtures/browser-appearance.ts";
import { chooseOption } from "./choose-option.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-template-destination-"));
try {
  const path = join(profile, "User 1", "collection.anki2");
  const { reverse } = seedBrowserAppearance(path);
  const destination = "Vocabulary::Production";
  const runtime = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await runtime.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(8000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Note types").click();
    await page
      .locator("button[id^='type-']")
      .filter({ hasText: "Basic (and reversed card)" })
      .first()
      .click();
    await button("Edit template").click();
    const manager = page.getByRole("dialog", { name: "Manage card types", exact: true });
    const field = manager.getByRole("combobox", { name: "Deck for new cards" });
    const selectReverse = () => manager.getByLabel("Select Card 2", { exact: true }).click();
    await button("Manage card types").click();
    await selectReverse();
    await button("Create destination deck").click();
    const newDeck = page.getByRole("dialog", { name: "New deck", exact: true });
    const name = newDeck.getByRole("textbox", { name: "Deck name" });
    await name.fill(destination);
    await name.press("Enter");
    await newDeck.waitFor({ state: "hidden" });
    await field.getByText(destination, { exact: true }).waitFor();
    await manager.getByRole("button", { name: "Cancel" }).click();
    await button("Manage card types").click();
    await selectReverse();
    await field.getByText("Deck chosen when adding", { exact: true }).waitFor();
    await chooseOption(field, { label: destination });
    await page.setViewportSize({ width: 390, height: 720 });
    assert.ok(await manager.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
      await manager.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "manage-card-deck.png"),
        animations: "disabled",
      });
    }
    await manager.getByRole("button", { name: "Apply to draft" }).click();
    await verifyQuitGuard(page, runtime, "Card templates");
    await button("Save templates").click();
    await page.getByRole("dialog", { name: "Card template editor" }).waitFor({ state: "hidden" });
  } finally {
    await runtime.close();
  }
  const collection = await openAnkiCollection(path);
  try {
    const { noteTypeId } = await collection.getNote(reverse.noteId);
    const layout = await readTemplateLayout(path, noteTypeId);
    const deck = (await collection.decks()).find((d) => d.name === destination);
    assert.ok(deck);
    assert.deepEqual(
      layout.templates.map((t) => t.targetDeckId),
      [undefined, String(deck.id)],
    );
  } finally {
    await collection.close();
  }
  console.log(
    "Packaged editor creates a destination, discards draft selection, and persists the reverse card override.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
