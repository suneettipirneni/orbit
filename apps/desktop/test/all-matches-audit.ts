import { scrollBrowser } from "./scroll-browser.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Call } from "@orbit/contracts";
import type { Page } from "playwright-core";

export async function verifyAllMatches(page: Page, engine: { call: Call }, directory: string) {
  const search = page.getByRole("searchbox", { name: "Search cards" });
  const allPage = page.getByRole("checkbox", { name: "Select loaded cards" });
  const promote = page.getByRole("button", { name: "Select all 52 cards" });
  const shortcut = process.platform === "darwin" ? "Meta+a" : "Control+a";
  const originalSize = page.viewportSize()!;
  await page.setViewportSize({ width: 1240, height: 720 });
  await allPage.check();
  await page.getByText("50 selected", { exact: true }).waitFor();
  await promote.waitFor();
  const toolbar = page.getByRole("group", { name: "Selected card actions" });
  const oneLine = await toolbar.evaluate((el) => {
    const more = el.querySelector('[aria-label="More"]')!.getBoundingClientRect();
    const scope = el.querySelector(".batch-count")!.getBoundingClientRect();
    return more.top < scope.bottom && more.bottom > scope.top;
  });
  assert.ok(oneLine, "Selected card actions should fit one row beside the inspector at 1240px");
  await page.screenshot({ path: join(directory, "select-all-matches.png") });
  await search.fill("tag:nothing-submitted");
  await search.press(shortcut);
  assert.equal(
    await search.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!),
    "tag:nothing-submitted".length,
  );
  await promote.click();
  await page.getByText("All 52 selected", { exact: true }).waitFor();
  assert.equal(
    await page.locator(".batch-count strong").evaluate((el) => el === document.activeElement),
    true,
  );
  await scrollBrowser(page, "end", 52);
  assert.ok(await allPage.isChecked());
  await page.getByRole("button", { name: "Tags", exact: true }).click();
  await page.getByLabel("Tags to add").fill("all-matches-audit");
  await page.getByRole("button", { name: "Add tags", exact: true }).click();
  await page.getByText("Updated tags on 52 notes.").waitFor();
  const count = async (query: string) =>
    (await engine.call("browseNotes", { query, scope: "all", page: 0 })).total;
  assert.equal(await count("tag:all-matches-audit -tag:batch-audit"), 0);
  assert.equal(await count("tag:all-matches-audit"), 52);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByText("Tag change undone.").waitFor();
  assert.equal(await count("tag:all-matches-audit"), 0);
  await search.fill("tag:batch-audit");
  await page.getByRole("button", { name: "Notes", exact: true }).click();
  const notes = page.getByRole("table", { name: "Notes" });
  await notes
    .locator("th[scope=row] button")
    .first()
    .press(shortcut)
    .catch(async (error) => {
      console.log(await page.locator("body").innerText());
      await page.screenshot({ path: join(directory, "notes-mode-failure.png") });
      console.log(directory);
      throw error;
    });
  await page.getByText("All 52 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await scrollBrowser(page, "start");
  await page.getByText("All 52 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Clear selection", exact: true }).click();
  await page.setViewportSize(originalSize);
}
