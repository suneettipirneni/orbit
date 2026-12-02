import { scrollBrowser } from "./scroll-browser.ts";
import { chooseOption } from "./choose-option.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyScheduling(page: Page, engine: { call: Call }) {
  const check = page.locator(".browser-table tbody [role=checkbox]").first();
  const action = page.getByLabel("Action", { exact: true });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const firstId = async () =>
    Number(
      (await page.locator(".browser-table tbody th button").first().getAttribute("id"))!.slice(5),
    );
  await page.setViewportSize({ width: 1280, height: 760 });
  const a = await firstId();
  await check.check();
  await scrollBrowser(page, "end", 52);
  const b = await firstId();
  await check.check();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Scheduling…", exact: true }).click();
  await page.locator(".inline-detail").getByText("2 selected cards").waitFor();
  await button("In a week").click();
  await button("Set due date").click();
  await page.getByText("Set due date for 2 cards.").waitFor();
  const matches = (extra: string) =>
    engine.call("cardGridSource", {
      query: "cid:" + a + "," + b + " " + extra,
      scope: "all",
      page: 0,
    });
  assert.equal((await matches("is:review")).total, 2);
  await button("Undo").click();
  await page.getByText("Scheduling change undone.").waitFor();
  assert.equal((await matches("is:new")).total, 2);
  await page.setViewportSize({ width: 320, height: 640 });
  await check.check();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Scheduling…", exact: true }).click();
  await chooseOption(action, "grade");
  assert.ok(await button("Grade now").isDisabled());
  await page.getByRole("radio", { name: "Good", exact: true }).check();
  const box = await button("Grade now").boundingBox();
  assert.ok(box && box.x >= 0 && box.x + box.width <= 320 && box.y + box.height <= 641);
  await button("Grade now").click();
  await page.getByText("Graded 1 card Good.").waitFor();
  await button("Undo").click();
  await page.getByText("Scheduling change undone.").waitFor();
  await check.check();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Scheduling…", exact: true }).click();
  await chooseOption(action, "reposition");
  await page.getByLabel("Start position").fill("601");
  await button("Reposition new cards").click();
  await page.getByText("Repositioned 1 card.").waitFor();
  await button("Undo").click();
  await page.getByText("Scheduling change undone.").waitFor();
  await check.check();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Scheduling…", exact: true }).click();
  await chooseOption(action, "reset");
  await button("Cancel").click();
  await page.waitForFunction(() => document.activeElement?.id === "batch-more-actions");
  await button("Clear selection").click();
  await page.setViewportSize({ width: 390, height: 640 });
}
