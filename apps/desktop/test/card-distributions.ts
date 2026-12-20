import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { seedDistributions } from "../../../packages/collection/test/fixtures/card-distributions.ts";
import { chooseOption } from "./choose-option.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-packaged-distributions-"));
try {
  const { classicId, fsrsId } = seedDistributions(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(6000);
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    const trigger = page.getByRole("button", { name: "Card distributions", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Card distributions" });
    const choice = dialog.getByRole("combobox", { name: "Distribution" });
    const bar = (name: string) => dialog.getByRole("progressbar", { name, exact: true });
    const separate = dialog.getByRole("switch", { name: "Separate suspended and buried cards" });
    async function count(name: string, expected: string) {
      await bar(name).waitFor();
      assert.equal(await bar(name).getAttribute("aria-valuetext"), expected);
    }
    await count("Suspended", "1 of 5 cards");
    const out = process.env.ORBIT_SCREENSHOT_DIR;
    async function capture(name: string) {
      if (!out) return;
      await mkdir(out, { recursive: true });
      await page.screenshot({
        path: join(out, name + ".png"),
        animations: "disabled",
        scale: "css",
      });
    }
    await capture("card-states");
    await separate.click();
    await bar("Suspended").waitFor({ state: "hidden" });
    await count("New", "3 of 5 cards");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await chooseOption(page.getByRole("combobox", { name: "Deck scope" }), {
      label: "Natural history",
    });
    await trigger.click();
    await count("Young", "1 of 2 cards");
    assert.equal(await separate.isChecked(), false);
    await chooseOption(choice, { label: "Review interval" });
    await count("7–20 days", "1 of 2 cards");
    await count("21–89 days", "1 of 2 cards");
    await page.setViewportSize({ width: 320, height: 620 });
    await capture("intervals-320");
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await chooseOption(choice, { label: "Ease" });
    await count("250–299%", "1 of 1 card");
    await chooseOption(choice, { label: "FSRS stability" });
    await count("21–89 days", "1 of 1 card");
    for (const label of ["FSRS difficulty", "FSRS retrievability"]) {
      await chooseOption(choice, { label });
      await dialog.getByText("1 card", { exact: true }).waitFor();
      assert.equal(await dialog.getByRole("progressbar").count(), 5);
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.ok(await trigger.evaluate((el) => el === document.activeElement));
    await chooseOption(page.getByRole("combobox", { name: "Deck scope" }), { label: "Archive" });
    await trigger.click();
    await dialog.getByText("This scope contains no cards.", { exact: true }).waitFor();
    await chooseOption(choice, { label: "Review interval" });
    await dialog
      .getByText("No cards in this scope have this scheduling value.", { exact: true })
      .waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1120, height: 720 });
    for (const [view, bin, id] of [
      ["Card state", "Young", classicId],
      ["Review interval", "7–20 days", classicId],
      ["Ease", "250–299%", classicId],
      ["FSRS stability", "21–89 days", fsrsId],
      ["FSRS difficulty", "40–59%", fsrsId],
      ["FSRS retrievability", "80–100%", fsrsId],
    ]) {
      await chooseOption(page.getByRole("combobox", { name: "Deck scope" }), {
        label: "Natural history",
      });
      await trigger.click();
      if (view !== "Card state") await chooseOption(choice, { label: view });
      await dialog.getByRole("button", { name: "Browse cards · " + bin }).click();
      await page.locator('tr[data-browser-row="' + id + '"]').waitFor();
      assert.equal(await page.locator("tr[data-browser-row]").count(), 1);
      await page.getByRole("button", { name: "Statistics", exact: true }).click();
    }
    console.log(
      "Packaged card distributions passed for nested deck scope, saved inactive display, classic and FSRS values, keyboard dismissal and 320px layout.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
