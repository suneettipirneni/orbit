import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
const profile = await mkdtemp(join(tmpdir(), "orbit-simulator-ui-"));
try {
  const database = join(profile, "User 1", "collection.anki2");
  await mkdir(join(profile, "User 1"), { recursive: true });
  {
    using core = openCollection(database, { create: true });
    const api = presetCommands(core);
    const view = api.deckPresets({ deckId: 1 });
    api.saveDeckPreset({ ticket: view.ticket, presetId: view.assigned, changes: {}, fsrs: true });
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
    const options = page.getByRole("dialog", { name: "Deck options", exact: true });
    await options.getByRole("tab", { name: "FSRS", exact: true }).click();
    await options.getByRole("button", { name: "Simulate", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Study simulator", exact: true });
    const days = dialog.getByRole("spinbutton", { name: "Forecast length" });
    await days.fill("30");
    const run = dialog.getByRole("button", { name: "Run simulation", exact: true });
    await run.click();
    await dialog.getByRole("alert").filter({ hasText: "no cards to simulate" }).waitFor();
    await dialog.getByRole("spinbutton", { name: "Additional new cards" }).fill("60");
    await days.fill("0");
    await run.click();
    assert.equal(
      await days.evaluate((input) => (input as HTMLInputElement).validity.rangeUnderflow),
      true,
    );
    await days.fill("30");
    await run.click();
    const result = dialog.getByRole("region", { name: "Simulation forecast" });
    await result.waitFor();
    assert.match(await result.innerText(), /60 new cards introduced/);
    const retention = dialog.getByRole("spinbutton", { name: "Desired retention" });
    const originalRetention = await retention.inputValue();
    const estimate = dialog.getByRole("button", { name: "Estimate retention", exact: true });
    await estimate.click();
    const estimateTitle = dialog.getByText(/^Estimated retention ·/);
    await estimateTitle.waitFor();
    const percent = Number((await estimateTitle.innerText()).match(/([\d.]+)%/)![1]);
    assert.ok(percent >= 70 && percent <= 95);
    assert.equal(
      await retention.inputValue(),
      originalRetention,
      "Estimation does not apply itself",
    );
    const useEstimate = dialog.getByRole("button", { name: "Use in forecast", exact: true });
    await dialog.getByRole("spinbutton", { name: "Additional new cards" }).fill("61");
    assert.ok(await useEstimate.isDisabled(), "Changed assumptions invalidate the estimate");
    await dialog.getByRole("spinbutton", { name: "Additional new cards" }).fill("60");
    await useEstimate.click();
    assert.equal(Number(await retention.inputValue()), percent);
    assert.ok(await retention.evaluate((el) => (el as HTMLInputElement).validity.valid));
    // Enter in a numeric field runs the primary forecast, not another optimization.
    const commands: string[] = [];
    page.on("request", (request) => {
      if (request.url().endsWith("/api") && request.method() === "POST")
        commands.push(request.postDataJSON().command);
    });
    await retention.press("Enter");
    await result.waitFor();
    assert.ok(commands.includes("simulateDeckPreset"));
    assert.ok(!commands.includes("estimatePresetRetention"));
    await dialog.getByRole("tab", { name: "Time", exact: true }).click();
    await dialog.getByRole("tab", { name: "Retention", exact: true }).click();
    await dialog.getByRole("tab", { name: "Cards", exact: true }).click();
    await days.fill("60");
    await dialog.getByRole("status").filter({ hasText: "Assumptions changed" }).waitFor();
    await run.click();
    await result.getByText(/60 days/).waitFor();
    const out = process.env.ORBIT_SCREENSHOT_DIR;
    if (out) {
      await estimate.click();
      await useEstimate.waitFor();
      await useEstimate.click();
      await run.click();
      await result.getByText(/60 days/).waitFor();
      await mkdir(out, { recursive: true });
      await page.screenshot({
        path: join(out, "simulator.png"),
        animations: "disabled",
        scale: "css",
      });
      await page.screenshot({
        path: join(out, "retention-estimate.png"),
        animations: "disabled",
        scale: "css",
      });
    }
    await days.fill("1");
    await run.click();
    await result.getByText(/1 days/).waitFor();
    assert.ok((await result.locator(".recharts-line-dot").count()) > 0);
    await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      await options.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
      true,
    );
    await options.getByRole("button", { name: /^Training history/ }).click();
    await options.getByRole("textbox", { name: "Training search", exact: true }).fill("cid:0");
    const cutoff = options.getByRole("textbox", {
      name: "Ignore cards reviewed before",
      exact: true,
    });
    await cutoff.fill("2026-02-29");
    assert.equal(
      await options.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
      true,
    );
    await options.getByText("Enter a valid date as YYYY-MM-DD, or leave blank.").waitFor();
    await cutoff.fill("2024-02-29");
    assert.equal(
      await options.getByRole("button", { name: "Simulate", exact: true }).isDisabled(),
      true,
    );
    await options.getByRole("button", { name: "Save changes", exact: true }).click();
    await options.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Deck options", exact: true }).click();
    await options.getByRole("tab", { name: "FSRS", exact: true }).click();
    if (out)
      await page.screenshot({
        path: join(out, "fsrs-settings.png"),
        animations: "disabled",
        scale: "css",
      });
    await options.getByRole("button", { name: /^Training history/ }).click();
    assert.equal(
      await options.getByRole("textbox", { name: "Training search", exact: true }).inputValue(),
      "cid:0",
    );
    assert.equal(
      await options
        .getByRole("textbox", { name: "Ignore cards reviewed before", exact: true })
        .inputValue(),
      "2024-02-29",
    );
    if (out)
      await page.screenshot({
        path: join(out, "training-options.png"),
        animations: "disabled",
        scale: "css",
      });
    await options.getByRole("tab", { name: "Reviews", exact: true }).click();
    await options.getByRole("button", { name: /^Easy days/ }).click();
    const sunday = options.getByRole("group", { name: "Sunday", exact: true });
    await sunday.getByRole("button", { name: "Minimum", exact: true }).click();
    await options
      .getByRole("group", { name: "Saturday", exact: true })
      .getByRole("button", { name: "Reduced", exact: true })
      .click();
    await options.getByRole("button", { name: "Save changes", exact: true }).click();
    await options.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Deck options", exact: true }).click();
    await options.getByRole("tab", { name: "Reviews", exact: true }).click();
    await options.getByRole("button", { name: /^Easy days/ }).click();
    assert.equal(
      await sunday
        .getByRole("button", { name: "Minimum", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await sunday.scrollIntoViewIfNeeded();
    const sundayBox = await sunday.boundingBox();
    const footerBox = await options
      .getByRole("button", { name: "Save changes", exact: true })
      .boundingBox();
    assert.ok(sundayBox && footerBox && sundayBox.y + sundayBox.height < footerBox.y);
    if (out)
      await page.screenshot({
        path: join(out, "easy-days.png"),
        animations: "disabled",
        scale: "css",
      });
    await options.getByRole("button", { name: "Rename preset", exact: true }).click();
    const name = options.getByRole("textbox", { name: "Preset name", exact: true });
    await name.fill("");
    assert.equal(
      await options.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
      true,
    );
    await options.getByRole("button", { name: "Cancel rename", exact: true }).click();
    await options.getByRole("button", { name: "Rename preset", exact: true }).click();
    await name.fill("Core learning");
    await options.getByRole("button", { name: "Save changes", exact: true }).click();
    await options.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Deck options", exact: true }).click();
    assert.match(
      await options.getByRole("combobox", { name: "Study preset", exact: true }).innerText(),
      /Core learning/,
    );
    if (out)
      await page.screenshot({
        path: join(out, "renamed-preset.png"),
        animations: "disabled",
        scale: "css",
      });
    await options.getByRole("button", { name: "Cancel", exact: true }).click();
  } finally {
    await app.close();
  }
  using core = openCollection(database);
  assert.equal(core.query("SELECT count(*) FROM cards")[0][0], 0);
  const saved = presetCommands(core).deckPresets({ deckId: 1 });
  assert.equal(saved.presets.find((preset) => preset.id === saved.assigned)!.retentionPercent, 90);
  console.log(
    "Verified simulator recovery, charts and reruns; training-scope validation and persistence; Easy Days choices, persistence and footer reachability; unchanged card collection.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
