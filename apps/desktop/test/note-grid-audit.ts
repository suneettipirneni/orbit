import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { scrollBrowser } from "./scroll-browser.ts";

const added = [
  ["question", "Question"],
  ["answer", "Answer"],
  ["deck", "Deck"],
  ["due", "Due"],
  ["cardEase", "Avg. ease"],
  ["intervalDays", "Avg. interval"],
  ["originalPosition", "Original position"],
  ["difficulty", "Difficulty"],
  ["stability", "Stability"],
  ["retrievability", "Retrievability"],
] as const;

export async function verifyNoteGridColumns(page: Page) {
  const table = page.getByRole("table", { name: "Notes" });
  const columns = page.getByRole("button", { name: "Columns", exact: true });
  await columns.click();
  for (const [, label] of added)
    await page.getByRole("menuitemcheckbox", { name: label, exact: true }).click();
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () =>
      !!document
        .querySelector("table[aria-label=Notes] tbody [data-column=question]")
        ?.textContent?.trim(),
  );
  await table.locator("tbody [data-column=answer]").filter({ hasText: /\S/ }).first().waitFor();
  for (const [key, label] of added) {
    const header = table.locator('thead th[data-column="' + key + '"]');
    const sortable = ["deck", "due", "cardEase", "intervalDays", "originalPosition"].includes(key);
    assert.equal(
      await header
        .getByRole("button", { name: "Sort by " + label.toLowerCase(), exact: true })
        .count(),
      sortable ? 1 : 0,
    );
    assert.ok(
      (
        await table
          .locator('tbody [data-column="' + key + '"]')
          .first()
          .textContent()
      )?.trim(),
      key,
    );
  }
  await table.getByRole("button", { name: "Sort by avg. interval" }).click();
  await table.locator("th[data-column=intervalDays][aria-sort=ascending]").waitFor();
  await table.getByRole("button", { name: "Sort by avg. interval" }).click();
  await table.locator("th[data-column=intervalDays][aria-sort=descending]").waitFor();
  await columns.click();
  for (const [, label] of added)
    await page.getByRole("menuitemcheckbox", { name: label, exact: true }).click();
  await page.keyboard.press("Escape");
}

export async function verifyNoteGrid(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const table = page.getByRole("table", { name: "Notes" });
  await button("Notes").click();
  await table.waitFor();
  await verifyNoteGridColumns(page);
  await button("Columns").click();
  await page.getByRole("menuitemcheckbox", { name: "Reviews", exact: true }).click();
  await page.keyboard.press("Escape");
  await button("Sort by reviews").click();
  await table.locator('th[data-column="reviews"][aria-sort="ascending"]').waitFor();
  await scrollBrowser(page, "start");
  const rows = table.locator("tbody tr[data-browser-row]");
  const ids = await rows.evaluateAll((elements) =>
    elements.slice(1, 3).map((el) => el.getAttribute("data-browser-row")),
  );
  for (const id of ids)
    await table.locator(`[data-browser-row="${id}"]`).getByRole("checkbox").check();
  await table
    .locator(`[data-browser-row="${ids[1]}"] [data-column="reviews"]`)
    .click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Row actions", exact: true });
  await menu.getByText("2 notes selected", { exact: true }).waitFor();
  await menu.getByRole("menuitem", { name: "Edit tags…" }).click();
  await button("Cancel").click();
  await button("Cards").click();
  const cards = page.getByRole("grid", { name: "Cards" });
  await cards.waitFor();
  assert.equal(await cards.locator('thead [data-column="reviews"]').count(), 0);
  await cards.locator('th[data-column="due"][aria-sort="descending"]').waitFor();
  await button("Notes").click();
  await table.locator('th[data-column="reviews"][aria-sort="ascending"]').waitFor();
  await button("Cards").click();
  await cards.waitFor();
  await page.getByText("2 selected", { exact: true }).waitFor();
  await button("Clear selection").click();
}
