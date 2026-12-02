import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyBrowserInspection(page: Page, directory: string) {
  const browser = page.locator(".browser-workspace");
  const panel = browser.locator(".inline-detail");
  const rows = browser.getByRole("grid").locator("tbody tr[data-browser-row]");
  const question = (i: number) => rows.nth(i).locator("th button");
  const first = await question(0).innerText();
  const second = await question(1).innerText();

  await rows.nth(1).getByRole("checkbox").check();
  await question(1).click();
  await panel.getByRole("heading", { name: second, exact: true }).waitFor();
  await question(0).focus();
  await page.keyboard.press("Enter");
  await panel.getByRole("heading", { name: first, exact: true }).waitFor();
  assert.equal(await rows.nth(0).getByRole("checkbox").isChecked(), false);
  assert.equal(await rows.nth(1).getByRole("checkbox").isChecked(), true);
  await browser.getByText("1 selected", { exact: true }).waitFor();
  assert.equal(
    await question(0).evaluate((button) => getComputedStyle(button).outlineStyle),
    "none",
  );
  assert.equal(
    await rows
      .first()
      .locator("th")
      .evaluate((cell) => getComputedStyle(cell).outlineStyle),
    "solid",
  );
  const selectAll = browser.getByRole("checkbox", { name: "Select loaded cards" });
  assert.equal(await selectAll.getAttribute("aria-checked"), "mixed");
  assert.ok(await selectAll.locator('[data-slot="checkbox-indicator"] svg').isVisible());
  await page.screenshot({ path: join(directory, "browser-selection.png") });

  const bounds = await browser.evaluate((el) => {
    const rect = (s: string) => el.querySelector(s)!.getBoundingClientRect();
    const panel = rect(".inline-detail");
    const toolbar = rect(".browser-controls");
    const shell = el.getBoundingClientRect();
    return {
      top: panel.top - shell.top,
      bottom: shell.bottom - panel.bottom,
      overlap: toolbar.right - panel.left,
      footer: panel.bottom - rect(".drawer-footer").bottom,
    };
  });
  assert.ok(
    Object.values(bounds).every((n) => Math.abs(n) <= 1),
    JSON.stringify(bounds),
  );
  await browser.getByRole("button", { name: "Clear selection" }).click();

  const search = browser.getByRole("searchbox", { name: "Search cards" });
  await browser.locator('thead [data-column="tags"]').hover();
  await browser.getByRole("button", { name: "Filter by tags" }).click();
  const tags = page.getByRole("dialog", { name: "Filter by tags" });
  const value = tags.getByRole("combobox", { name: "Value", exact: true });
  await value.fill("sta");
  await page.getByRole("option", { name: "stars", exact: true }).waitFor();
  await value.press("ArrowDown");
  await value.press("Enter");
  await tags.getByRole("button", { name: "Apply filter" }).click();
  await browser.getByText("6 matching cards").waitFor();
  await search.fill("unfinished");
  await search.press("Escape");
  assert.equal(await search.inputValue(), '"tag:stars"');
  await browser.getByRole("button", { name: "Clear search" }).click();
  await browser.getByText("28 matching cards").waitFor();
  assert.ok(await search.evaluate((el) => document.activeElement === el));
}
