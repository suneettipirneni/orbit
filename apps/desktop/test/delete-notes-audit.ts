import { scrollBrowser } from "./scroll-browser.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyNoteDeletion(page: Page, engine: { call: Call }) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const notes = page.getByRole("table", { name: "Notes" });
  const first = notes.locator("tbody [role=checkbox]").first();
  const firstId = async () =>
    Number((await notes.locator("tbody th button").first().getAttribute("id"))!.slice(5));
  await page.setViewportSize({ width: 1280, height: 760 });
  await first.check();
  await notes
    .locator("tbody [role=checkbox]")
    .nth(4)
    .click({ modifiers: ["Shift"] });
  await page.getByText("5 selected", { exact: true }).waitFor();
  assert.ok(
    await notes
      .locator("thead [role=checkbox]")
      .evaluate((el) => el.getAttribute("aria-checked") === "mixed"),
  );
  await button("Clear selection").click();
  const a = await firstId();
  await first.check();
  await scrollBrowser(page, "end", 52);
  const b = await firstId();
  assert.notEqual(a, b);
  await first.check();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Delete notes…", exact: true }).click();
  await page
    .locator(".inline-detail")
    .getByText("Deleting 2 notes will remove 2 cards from your collection.")
    .waitFor();
  await button("Cancel").click();
  await page.getByText("2 selected", { exact: true }).waitFor();
  await button("More").click();
  await page.getByRole("menuitem", { name: "Delete notes…", exact: true }).click();
  await button("Delete 2 notes").click();
  await page.getByText("Deleted 2 notes and 2 cards.").waitFor();
  await page.getByText("50 matching notes").waitFor();
  const search = () =>
    engine.call("browseNotes", { scope: "all", page: 0, query: "nid:" + a + "," + b });
  assert.equal((await search()).total, 0);
  await button("Undo").click();
  await page.getByText("Restored 2 notes and 2 cards.").waitFor();
  assert.equal((await search()).total, 2);
  await page.setViewportSize({ width: 390, height: 640 });
}
