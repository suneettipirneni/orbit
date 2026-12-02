import assert from "node:assert/strict";
import { join } from "node:path";
import type { ElectronApplication, Page } from "playwright-core";
import { menuAction } from "./collection-history.ts";

export async function verifyDailyLimits(
  page: Page,
  runtime: ElectronApplication,
  directory: string,
) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByRole("textbox", { name, exact: true });
  const newCount = page.locator(".deck-counts .new dd span");
  const original = await newCount.innerText();
  assert.ok(Number(original) > 0);
  await runtime.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById("open-daily-limits");
    if (!item?.enabled) throw new Error("Missing deck limits menu action");
    item.click();
  });
  const perDeck = field("This deck new cards per day");
  const today = field("Today only new cards per day");
  const preset = field("Preset new cards per day");
  await perDeck.waitFor();
  assert.ok(await button("Save limits").isDisabled());
  const originalPreset = await preset.inputValue();
  await preset.fill("");
  assert.ok(await button("Save limits").isDisabled());
  await preset.fill("5");
  await page
    .getByRole("status")
    .filter({ hasText: /Updates the shared preset for .* decks/ })
    .waitFor();
  assert.equal(await perDeck.getAttribute("placeholder"), "Use 5");
  assert.ok(await button("Save limits").isEnabled());
  await perDeck.fill("3");
  assert.equal(await today.getAttribute("placeholder"), "Use 3");
  await today.fill("0");
  await page.screenshot({ path: join(directory, "daily-limits-wide.png"), scale: "css" });
  await runtime.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(320, 420),
  );
  await page.getByRole("dialog", { name: "Daily limits" }).waitFor();
  assert.equal(await today.inputValue(), "0");
  const body = page.locator(".detail-drawer .drawer-body");
  assert.ok(await body.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await today.fill("-1");
  await page.getByRole("alert").getByText("Enter a whole number from 0 to 9999.").waitFor();
  assert.ok(await button("Save limits").isDisabled());
  await today.fill("0");
  const impact = page.locator(".detail-drawer .drawer-footer .limit-impact");
  assert.ok(
    await impact.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight;
    }),
  );
  await page.screenshot({ path: join(directory, "daily-limits-drawer.png"), scale: "css" });
  await button("Save limits").click();
  await page.waitForFunction(
    () => document.querySelector(".deck-counts .new dd span")?.textContent === "0",
  );
  await button("Daily limits").click();
  await today.waitFor();
  assert.equal(await preset.inputValue(), "5");
  assert.equal(await perDeck.inputValue(), "3");
  assert.equal(await today.inputValue(), "0");
  await today.fill("");
  await button("Cancel").click();
  assert.equal(await newCount.innerText(), "0");
  await menuAction(runtime, "undo", "Deck");
  await page.waitForFunction(
    (expected) => document.querySelector(".deck-counts .new dd span")?.textContent === expected,
    original,
  );
  await runtime.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setContentSize(1280, 800),
  );
  await button("Daily limits").click();
  await preset.waitFor();
  assert.equal(await preset.inputValue(), originalPreset);
  assert.equal(await today.inputValue(), "");
  await button("Cancel").click();
}
