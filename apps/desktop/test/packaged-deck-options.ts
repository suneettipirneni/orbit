import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import { verifyPresetAdvice } from "./preset-advice.ts";
import { verifyUnusedPreset } from "./unused-preset.ts";
import { verifyPresetAudio } from "./preset-audio.ts";
import { verifyInsertionOrder } from "./preset-insertion-order.ts";
import { verifyHistoricalRetention } from "./preset-historical-retention.ts";
import { verifyPresetReset } from "./preset-reset.ts";
import { verifyPresetRemoval } from "./preset-removal.ts";
import { verifyManualParameters } from "./preset-parameters.ts";
import { editClassicMultipliers, verifyClassicMultipliers } from "./classic-multipliers.ts";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { chooseOption } from "./choose-option.ts";
import { addPresetReviewHistory } from "./preset-review-history.ts";

const directory = await mkdtemp(join(tmpdir(), "orbit-deck-options-"));
const screenshots = process.env.ORBIT_SCREENSHOT_DIR;
const launch = () =>
  _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
try {
  let deckId: number;
  const collection = await openAnkiCollection(join(directory, "User 1", "collection.anki2"), {
    create: true,
  });
  try {
    deckId = await collection.createDeck("Astronomy");
    const basic = (await collection.noteTypes()).find((type) => type.name === "Basic")!;
    await collection.addNote({
      deckId,
      noteTypeId: basic.id,
      fields: { Front: "Which planet has prominent rings?", Back: "Saturn" },
    });
    await collection.createDeck("Mathematics");
  } finally {
    await collection.close();
  }
  const app = await launch();
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await page.getByRole("button", { name: "Astronomy", exact: true }).click();
    const trigger = page.getByRole("button", { name: "Deck options", exact: true });
    await trigger.waitFor();
    const enabled = await app.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById("open-deck-options");
      if (item?.enabled) item.click();
      return item?.enabled;
    });
    assert.equal(enabled, true);
    const dialog = page.getByRole("dialog", { name: "Deck options", exact: true });
    const button = (name: string) => dialog.getByRole("button", { name, exact: true });
    const tab = (name: string) => dialog.getByRole("tab", { name, exact: true });
    const steps = dialog.getByRole("textbox", { name: "Learning steps", exact: true });
    await steps.waitFor();
    assert.equal(await button("Save changes").isDisabled(), true);
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await dialog.screenshot({
        path: join(screenshots, "shared-preset.png"),
        scale: "css",
        animations: "disabled",
      });
    }
    await verifyPresetAdvice(dialog);
    await verifyUnusedPreset(page, dialog, trigger);
    await verifyPresetRemoval(page, dialog, trigger);
    await verifyPresetReset(page, dialog, trigger);
    await verifyPresetAudio(dialog, trigger);
    await verifyInsertionOrder(dialog, trigger);
    await verifyHistoricalRetention(dialog, trigger);
    await verifyManualParameters(dialog, trigger);
    await editClassicMultipliers(app, page, dialog, screenshots);
    await trigger.click();
    await steps.fill("wrong");
    await dialog.getByText(/Use positive durations/).waitFor();
    await steps.fill("30s 8m");
    await tab("FSRS").click();
    await dialog.getByRole("switch", { name: "Use FSRS" }).check();
    const reschedule = dialog.getByRole("switch", {
      name: "Reschedule cards on change",
      exact: true,
    });
    assert.equal(await reschedule.isChecked(), false);
    await button("Evaluate").click();
    await dialog.getByText(/Insufficient review history/).waitFor();
    await button("Optimize").click();
    await dialog.getByText("No eligible review history for this preset.").waitFor();
    await button("Copy preset").click();
    await dialog.getByRole("textbox", { name: "New preset name" }).fill("Observing season");
    await tab("Order").click();
    await chooseOption(dialog.getByRole("combobox", { name: "Sort new cards by", exact: true }), {
      label: "Random",
    });
    await tab("Siblings").click();
    await dialog.getByRole("switch", { name: "New siblings", exact: true }).check();
    await tab("FSRS").click();
    await dialog.getByRole("switch", { name: "Use FSRS" }).check();
    const retention = dialog.getByRole("textbox", { name: "Preset retention" });
    await retention.fill("105");
    await dialog.getByText("Enter 70–99%.").waitFor();
    assert.ok(await button("Create and apply").isDisabled());
    await retention.fill("87.5");
    await reschedule.check();
    await dialog.getByRole("switch", { name: "Check optimizer accuracy", exact: true }).uncheck();
    assert.equal(await button("Optimize").isDisabled(), true);
    await dialog.getByRole("textbox", { name: "This deck only" }).fill("94");
    if (screenshots)
      await dialog.screenshot({
        path: join(screenshots, "fsrs.png"),
        scale: "css",
        animations: "disabled",
      });
    assert.ok(
      await dialog
        .locator("[data-slot=field-set]")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "FSRS controls extend beyond the form",
    );
    await tab("Learning").click();
    assert.equal(await steps.inputValue(), "30s 8m");
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await dialog.screenshot({
        path: join(screenshots, "deck-options.png"),
        animations: "disabled",
        scale: "css",
      });
      await page.screenshot({
        path: join(screenshots, "workspace.png"),
        animations: "disabled",
        scale: "css",
      });
    }
    // Resize the native window while a draft is open.
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(320, 480),
    );
    await page.waitForFunction(() => innerWidth === 320 && innerHeight === 480);
    await steps.waitFor();
    assert.equal(await steps.inputValue(), "30s 8m");
    const footer = button("Create and apply");
    await footer.waitFor();
    await page.waitForFunction(
      (element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.bottom <= innerHeight && bounds.right <= innerWidth;
      },
      await footer.elementHandle(),
    );

    if (screenshots)
      await page.screenshot({
        path: join(screenshots, "compact.png"),
        animations: "disabled",
        scale: "css",
      });
    await chooseOption(dialog.getByRole("combobox", { name: "Scheduling section" }), "FSRS");
    await dialog.getByRole("textbox", { name: "This deck only" }).scrollIntoViewIfNeeded();
    assert.ok(
      await dialog
        .locator("[data-slot=field-set]")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      "Narrow FSRS controls extend beyond the form",
    );
    if (screenshots)
      await page.screenshot({
        path: join(screenshots, "fsrs-compact.png"),
        animations: "disabled",
        scale: "css",
      });
    await footer.click();
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await app.close();
  }
  await addPresetReviewHistory(join(directory, "User 1", "collection.anki2"), deckId);
  const restarted = await launch();
  try {
    const page = await restarted.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await page.getByRole("button", { name: "Astronomy", exact: true }).click();
    await page.getByRole("button", { name: "Deck options", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Deck options", exact: true });
    const select = dialog.getByRole("combobox", { name: "Study preset", exact: true });
    await select.waitFor();
    assert.match(await select.innerText(), /Observing season/);
    await verifyClassicMultipliers(dialog);
    await dialog.getByRole("tab", { name: "Learning", exact: true }).click();
    assert.equal(
      await dialog.getByRole("textbox", { name: "Learning steps", exact: true }).inputValue(),
      "30s 8m",
    );
    await dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
    assert.equal(await dialog.getByRole("switch", { name: "Use FSRS" }).isChecked(), true);
    assert.equal(
      await dialog
        .getByRole("switch", { name: "Check optimizer accuracy", exact: true })
        .isChecked(),
      false,
    );
    assert.equal(
      await dialog
        .getByRole("switch", { name: "Reschedule cards on change", exact: true })
        .isChecked(),
      false,
    );
    assert.equal(
      await dialog.getByRole("textbox", { name: "Preset retention" }).inputValue(),
      "87.5",
    );
    assert.equal(await dialog.getByRole("textbox", { name: "This deck only" }).inputValue(), "94");
    const optimize = dialog.getByRole("button", { name: "Optimize", exact: true });
    const evaluate = dialog.getByRole("button", { name: "Evaluate", exact: true });
    const scores = dialog.getByRole("table", { name: "FSRS evaluation" });
    await evaluate.click();
    await scores.getByRole("rowheader", { name: "Saved" }).waitFor();
    assert.ok(await dialog.getByRole("button", { name: "Save changes" }).isDisabled());
    await optimize.click();
    await dialog
      .getByText("160 training examples. Save changes to apply the new parameters.")
      .waitFor();
    await evaluate.click();
    const draftRow = scores.getByRole("row", { name: /Draft/ });
    await draftRow.waitFor();
    assert.match(await draftRow.innerText(), /\d+\.\d{4}\s+\d+\.\d{2}%/);
    if (screenshots)
      await dialog.screenshot({
        path: join(screenshots, "optimization.png"),
        animations: "disabled",
        scale: "css",
      });
    await page.setViewportSize({ width: 390, height: 700 });
    await draftRow.scrollIntoViewIfNeeded();
    assert.ok(await scores.evaluate((el) => el.scrollWidth <= el.parentElement!.clientWidth + 1));
    if (screenshots)
      await dialog.screenshot({
        path: join(screenshots, "evaluation-390.png"),
        animations: "disabled",
        scale: "css",
      });
    await page.setViewportSize({ width: 1280, height: 800 });
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Deck options", exact: true }).click();
    await dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
    await chooseOption(select, { label: "Default" });
    await dialog.getByRole("button", { name: "Use preset", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    const [review] = await Promise.all([
      waitForReviewer(restarted),
      page.getByRole("button", { name: "Study deck", exact: true }).click(),
    ]);
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    const [summary] = await Promise.all([
      restarted.waitForEvent("window"),
      review.getByRole("button", { name: /^Easy/ }).click(),
    ]);
    await summary.getByRole("heading", { name: "Session complete" }).waitFor();
  } finally {
    await restarted.close();
  }
  using db = new DatabaseSync(join(directory, "User 1", "collection.anki2"), { readOnly: true });
  const row = db.prepare("SELECT data FROM cards WHERE reps=1").get();
  assert.ok(row && typeof row.data === "string");
  const memory = JSON.parse(row.data);
  assert.ok(memory.s > 0 && memory.d >= 1);
  assert.ok(Math.abs(memory.dr - 0.94) < 0.0001, JSON.stringify(memory));
  console.log(
    "Packaged deck options passed shared scope, cloning, validation, assignment, restart and graded FSRS memory-state checks.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
