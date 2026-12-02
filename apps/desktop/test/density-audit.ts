import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyDensity(page: Page, directory: string) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole("button", { name: "Card browser", exact: true }).click();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const grid = page.getByRole("grid", { name: "Cards" });
  await grid.locator("tbody tr").first().waitFor();
  await grid.getByRole("columnheader", { name: /State/ }).waitFor();
  const dimensions = await grid.evaluate((el) => {
    const rows = Array.from(el.querySelectorAll("tbody tr"), (r) => r.getBoundingClientRect());
    const top = el.querySelector("thead")!.getBoundingClientRect().bottom;
    const bottom = el.parentElement!.getBoundingClientRect().bottom;
    return {
      row: rows[0].height,
      count: rows.filter(
        (r) => r.top >= top - 1 && r.bottom <= bottom + 1 && r.bottom <= innerHeight,
      ).length,
    };
  });
  assert.ok(
    dimensions.row >= 35 && dimensions.row <= 37 && dimensions.count >= 12,
    JSON.stringify(dimensions),
  );
  await page.screenshot({ path: join(directory, "card-grid-density.png") });
  const trigger = grid.getByRole("button", { name: "Filter by deck", exact: true });
  await trigger.focus();
  await trigger.press("Enter");
  const filter = page.getByRole("dialog", { name: "Filter by deck" });
  await filter.getByLabel("Value", { exact: true }).fill("Geography");
  await page.getByRole("option", { name: "Geography", exact: true }).click();
  const anchor = await trigger.boundingBox(),
    box = await filter.boundingBox();
  assert.ok(anchor && box && Math.abs(box.y - anchor.y - anchor.height) < 16);
  await page.screenshot({ path: join(directory, "card-column-filter.png") });
  await filter.getByRole("button", { name: "Apply filter", exact: true }).click();
  await page.getByText("6 matching cards", { exact: true }).waitFor();
  assert.equal(await grid.locator("tbody tr").count(), 6);
  assert.equal(
    await page.getByRole("searchbox", { name: "Search cards" }).inputValue(),
    '"deck:Geography"',
  );
  console.log("1280 × 720 card browser", dimensions);
}
