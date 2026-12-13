import { scrollBrowser } from "./scroll-browser.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyRowContextMenu(page: Page) {
  const rows = page.getByRole("grid", { name: "Cards" }).locator("tbody tr[data-browser-row]");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const menu = page.getByRole("menu", { name: "Row actions", exact: true });
  let first = rows.first();
  await first.getByRole("checkbox").check();
  await scrollBrowser(page, "end", 52);
  first = page.locator(
    '[data-browser-row="' + (await rows.first().getAttribute("data-browser-row")) + '"]',
  );
  await first.getByRole("checkbox").check();
  await first.locator('[data-column="question"]').click({ button: "right" });
  await menu.getByText("2 cards selected", { exact: true }).waitFor();
  assert.equal(await menu.getByRole("menuitem", { name: "Edit note", exact: true }).count(), 0);
  await menu.getByRole("menuitem", { name: "Delete notes…" }).click();
  await button("Delete 2 notes").waitFor();
  await button("Cancel").click();
  const other = page.locator(
    '[data-browser-row="' + (await rows.nth(1).getAttribute("data-browser-row")) + '"]',
  );
  const title = other.locator('[data-column="question"] button');
  await title.focus();
  await page.keyboard.press("Shift+F10");
  await menu.getByText("1 card selected", { exact: true }).waitFor();
  await menu.getByRole("menuitem", { name: "Edit note", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await other.getByRole("checkbox").isChecked(), true);
  assert.equal(await first.getByRole("checkbox").isChecked(), false);
  assert.ok(await title.evaluate((el) => document.activeElement === el));
  const cell = other.locator('[data-column="state"]');
  await cell.focus();
  await cell.press("Shift+F10");
  await menu.waitFor();
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.ok(await cell.evaluate((el) => document.activeElement === el));
  await title.click({ button: "right" });
  await menu.getByRole("menuitem", { name: "Card info", exact: true }).click();
  await page.frameLocator('[data-card-text] iframe[title="Card preview"]').locator("#qa").waitFor();
  await page.getByRole("link", { name: "Back to card browser" }).click();
  await scrollBrowser(page, "start");
  assert.equal(await rows.first().getByRole("checkbox").isChecked(), false);
  await button("Clear selection").click();
}
