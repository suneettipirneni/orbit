import { join } from "node:path";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyCardActions(page: Page, engine: { call: Call }, directory: string) {
  const checkbox = page.locator(".browser-table tbody [role=checkbox]").first();
  const cardId = Number(
    (await page.locator(".browser-table tbody th button").first().getAttribute("id"))!.slice(5),
  );
  async function perform(menu: string, item: string, message: string) {
    await checkbox.check();
    await page
      .getByRole("group", { name: "Selected card actions" })
      .getByRole("button", { name: "More", exact: true })
      .click();
    if (menu === "Flag")
      await page.getByRole("menuitem", { name: "Flag", exact: true }).press("ArrowRight");
    await page.getByRole("menuitem", { name: item, exact: true }).click();
    await page.getByText(message, { exact: true }).waitFor();
  }
  const dueCell = page.locator(".browser-table tbody tr").first().locator('[data-column="due"]');
  assert.ok(await dueCell.evaluate((cell) => cell.scrollWidth <= cell.clientWidth));
  await checkbox.check();
  const more = page
    .getByRole("group", { name: "Selected card actions" })
    .getByRole("button", { name: "More", exact: true });
  await more.press("ArrowDown");
  const flag = page.getByRole("menuitem", { name: "Flag", exact: true });
  await flag.press("ArrowRight");
  const popup = page.getByRole("menu", { name: "Flag" });
  await popup.waitFor();
  const box = await popup.boundingBox();
  assert.ok(
    box && box.x >= 0 && box.x + box.width <= 390 && box.y >= 0 && box.y + box.height <= 640,
  );
  await page.screenshot({ path: join(directory, "compact-flags.png") });
  await page.keyboard.press("Escape");
  await flag.press("ArrowRight");
  await page.getByRole("menuitem", { name: "Blue", exact: true }).click();
  await page.getByText("Flagged 1 card.").waitFor();
  await page.getByRole("img", { name: "Blue flag" }).waitFor();
  await perform("Bury", "Bury until tomorrow", "Buried 1 card.");
  await page
    .locator('tbody td[data-column="state"]')
    .getByText("Buried", { exact: true })
    .waitFor();
  await perform("Bury", "Unbury cards", "Unburied 1 card.");
  await perform("Suspend", "Suspend cards", "Suspended 1 card.");
  await page
    .locator('tbody td[data-column="state"]')
    .getByText("Suspended", { exact: true })
    .waitFor();
  await perform("Suspend", "Unsuspend cards", "Unsuspended 1 card.");
  assert.equal(
    (
      await engine.call("cardGridSource", {
        query: "cid:" + cardId + " flag:4",
        scope: "new",
        page: 0,
      })
    ).total,
    1,
  );
  await perform("Flag", "Remove flag", "Cleared flags on 1 card.");
  assert.equal(
    (
      await engine.call("cardGridSource", {
        query: "cid:" + cardId + " flag:0",
        scope: "new",
        page: 0,
      })
    ).total,
    1,
  );
}
