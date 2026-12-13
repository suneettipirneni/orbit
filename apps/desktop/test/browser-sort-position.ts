import assert from "node:assert/strict";
import type { Page } from "playwright-core";

/** Reversing a paginated result must retain the inspected and checked row. */
export async function verifySortPosition(page: Page, mode: string) {
  // The previous mode can still be visible while the selection is converted.
  await page.getByRole(mode === "Cards" ? "grid" : "table", { name: mode, exact: true }).waitFor();
  const first = page.getByRole("button", { name: "First result", exact: true });
  if (await first.isEnabled()) await first.click();
  await page.locator(".browser-table").evaluate((table) => {
    table.parentElement!.scrollTop = 0;
  });
  const row = page
    .locator("tbody tr[data-browser-row]")
    .filter({ has: page.getByRole("button", { name: "Specimen 00", exact: true }) });
  await row.getByRole("button", { name: "Specimen 00", exact: true }).click();
  await row.getByRole("checkbox").check();
  const sort = page.getByRole("button", {
    name: mode === "Cards" ? "Sort by due" : "Sort by sort field",
    exact: true,
  });
  if (mode === "Cards") {
    await sort.click();
    await page.locator('th[aria-sort="ascending"]').waitFor();
    await row.waitFor();
  }
  await sort.click();
  await page.locator('th[aria-sort="descending"]').waitFor();
  await page
    .locator("tr[data-inspected]")
    .getByRole("button", { name: "Specimen 00", exact: true })
    .waitFor();
  assert.ok(
    (await page.locator("tbody tr[data-browser-row]").count()) < 50,
    "Virtual window is bounded",
  );
  assert.equal(await row.getByRole("checkbox").isChecked(), true);
  await sort.click();
  await page.locator('th[aria-sort="ascending"]').waitFor();
  await page
    .locator("tr[data-inspected]")
    .getByRole("button", { name: "Specimen 00", exact: true })
    .waitFor();
  assert.ok(
    (await page.locator("tbody tr[data-browser-row]").count()) < 50,
    "Only the visible window is mounted",
  );
  assert.equal(await row.getByRole("checkbox").isChecked(), true);
  await row.getByRole("checkbox").uncheck();
}
