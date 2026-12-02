import assert from "node:assert/strict";
import { join } from "node:path";
import type { ElectronApplication, Locator, Page } from "playwright-core";
import { chooseOption } from "./choose-option.ts";

export async function editClassicMultipliers(
  app: ElectronApplication,
  page: Page,
  dialog: Locator,
  screenshots?: string,
) {
  const win = await app.browserWindow(page);
  const originalSize = await win.evaluate((w) => w.getContentSize());
  const field = (name: string) => dialog.getByRole("textbox", { name, exact: true });
  const tab = (name: string) => dialog.getByRole("tab", { name, exact: true });
  const save = dialog.getByRole("button", { name: "Save changes", exact: true });
  await tab("Reviews").click();
  const ease = field("Starting ease");
  assert.equal(await ease.inputValue(), "2.50");
  await ease.fill("2.5");
  assert.ok(await save.isDisabled());
  await ease.fill("1.30");
  await dialog.getByText("Enter a multiplier from 1.31 to 5.").waitFor();
  assert.ok(await save.isDisabled());
  await ease.fill("2.75");
  await field("Easy bonus").fill("1.45");
  await field("Hard interval").fill("0.85");
  await field("Interval modifier").fill("1.10");
  await field("New interval after Again").fill("0.35");
  if (screenshots)
    await dialog.screenshot({
      path: join(screenshots, "classic-multipliers.png"),
      animations: "disabled",
      scale: "css",
    });
  await win.evaluate((w) => w.setContentSize(390, 700));
  await page.waitForFunction(() => innerWidth === 390);
  const group = dialog.getByRole("group", { name: "SM-2 multipliers" });
  assert.ok(await group.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  const section = dialog.getByRole("combobox", { name: "Scheduling section" });
  await chooseOption(section, "FSRS");
  await dialog.getByRole("switch", { name: "Use FSRS" }).check();
  await chooseOption(section, "Reviews");
  assert.ok(await group.isHidden());
  await chooseOption(section, "FSRS");
  await dialog.getByRole("switch", { name: "Use FSRS" }).uncheck();
  await chooseOption(section, "Reviews");
  assert.equal(await ease.inputValue(), "2.75");
  await field("New interval after Again").scrollIntoViewIfNeeded();
  if (screenshots)
    await dialog.screenshot({
      path: join(screenshots, "classic-multipliers-390.png"),
      animations: "disabled",
      scale: "css",
    });
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await win.evaluate((w, [width, height]) => w.setContentSize(width, height), originalSize);
  await page.waitForFunction((width) => innerWidth === width, originalSize[0]);
}

export async function verifyClassicMultipliers(dialog: Locator) {
  await dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
  await dialog.getByRole("switch", { name: "Use FSRS" }).uncheck();
  await dialog.getByRole("tab", { name: "Reviews", exact: true }).click();
  for (const [label, value] of [
    ["Starting ease", "2.75"],
    ["Easy bonus", "1.45"],
    ["Hard interval", "0.85"],
    ["Interval modifier", "1.10"],
    ["New interval after Again", "0.35"],
  ]) {
    assert.equal(
      await dialog.getByRole("textbox", { name: label, exact: true }).inputValue(),
      value,
    );
  }
  await dialog.getByRole("tab", { name: "FSRS", exact: true }).click();
  await dialog.getByRole("switch", { name: "Use FSRS" }).check();
}
