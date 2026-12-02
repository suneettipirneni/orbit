import { scrollBrowser } from "./scroll-browser.ts";
import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { Call } from "@orbit/contracts";

export async function verifyNotesAcrossPages(page: Page, engine: { call: Call }) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const first = page
    .getByRole("table", { name: "Notes" })
    .locator("tbody tr[data-browser-row]")
    .first();
  await page.setViewportSize({ width: 1280, height: 760 });
  async function checkFirst() {
    const id = await first.locator("th button").getAttribute("id");
    await page
      .locator('[data-browser-row="' + id!.slice(5) + '"]')
      .getByRole("checkbox")
      .check();
    return Number(id!.slice(5));
  }
  const a = await checkFirst();
  await scrollBrowser(page, "end", 52);
  const b = await checkFirst();
  assert.notEqual(a, b);
  const name = "Basic (and reversed card)";
  await button("More").click();
  await page.getByRole("menuitem", { name: "Change note type…", exact: true }).click();
  await page.getByRole("combobox", { name: "New type", exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
  await button("Change type").click();
  await page.getByText("Changed 2 notes to " + name + ".", { exact: true }).waitFor();
  const selected = { scope: "all" as const, page: 0, query: "nid:" + a + "," + b };
  assert.equal((await engine.call("cardGridSource", selected)).total, 4);
  assert.equal(
    (
      await engine.call("cardGridSource", {
        ...selected,
        query: 'tag:batch-audit "note:' + name + '"',
      })
    ).total,
    4,
  );
  await button("Undo").click();
  await page.getByText("Note type change undone.").waitFor();
  assert.equal((await engine.call("cardGridSource", selected)).total, 2);
  await scrollBrowser(page, "start");
}
