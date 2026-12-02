import { chooseBrowserView } from "./choose-browser-view.ts";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { mkdir } from "node:fs/promises";
import type { ElectronApplication, Page } from "playwright-core";
import { chooseOption } from "./choose-option.ts";

export async function verifyBrowserDuplicates(
  runtime: ElectronApplication,
  page: Page,
  path: string,
  expected: number[],
) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Find duplicates" });
  const run = dialog.getByRole("button", { name: "Find duplicates", exact: true });
  const scope = dialog.getByRole("searchbox", { name: "Limit duplicate check to an Anki search" });
  const field = dialog.getByRole("combobox", { name: "Duplicate field" });
  const search = page.getByRole("searchbox", { name: "Search cards" });
  const draft = "tag:plant::fern OR tag:absent";
  const query = "(" + draft + ") is:new";
  function tagged() {
    using db = new DatabaseSync(path, { readOnly: true });
    return db
      .prepare("SELECT id FROM notes WHERE tags LIKE '% duplicate %' ORDER BY id")
      .all()
      .map((row) => Number(row.id));
  }
  const directory = process.env.ORBIT_DUPLICATE_SCREENSHOTS;
  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await chooseBrowserView(page, "new", "cards");
  const check = page.locator(".browser-table tbody [role=checkbox]").first();
  await check.check();
  await search.fill(draft);
  await button("Search options").click();
  await page.getByRole("menuitem", { name: "Find duplicates…", exact: true }).click();
  assert.equal(await scope.inputValue(), query);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await search.inputValue(), draft);
  assert.ok(await check.isChecked());

  await runtime.evaluate(({ Menu }) => {
    const item = Menu.getApplicationMenu()?.getMenuItemById("find-duplicates");
    if (!item?.enabled) throw Error("Find Duplicates is missing from the active browser menu");
    item.click();
  });
  await chooseOption(field, { label: "Back" });
  await run.click();
  const tag = dialog.getByRole("button", { name: "Tag all 2 notes" });
  await tag.waitFor();
  assert.ok(await dialog.getByRole("cell", { name: "Back", exact: true }).isVisible());
  if (directory) {
    await mkdir(directory, { recursive: true });
    await page.screenshot({
      path: join(directory, "Duplicate finder.png"),
      animations: "disabled",
    });
  }
  await page.setViewportSize({ width: 390, height: 720 });
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  if (directory)
    await page.screenshot({
      path: join(directory, "Duplicate finder-390.png"),
      animations: "disabled",
    });
  await scope.fill("tag:absent");
  assert.equal(await tag.count(), 0);
  await scope.press("Enter");
  await dialog.getByText(/No duplicate values found/).waitFor();
  await scope.fill(query);
  await scope.press("Enter");
  await tag.click();
  await dialog.getByText("Tagged 2 notes.").waitFor();
  assert.deepEqual(
    tagged(),
    expected.toSorted((a, b) => a - b),
  );
  await dialog.getByRole("button", { name: "Undo tag change" }).click();
  await dialog.getByText("Tag change undone.").waitFor();
  assert.deepEqual(tagged(), []);
  await dialog.getByRole("button", { name: "Browse notes" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("2 matching notes", { exact: true }).waitFor();
  const ids = (await page.getByRole("searchbox", { name: "Search notes" }).inputValue())
    .replace(/^nid:/, "")
    .split(",")
    .map(Number);
  assert.deepEqual(ids.toSorted(), expected.toSorted());
  await page.setViewportSize({ width: 320, height: 640 });
  await button("Search options").click();
  await page.getByRole("menuitem", { name: "Find duplicates…", exact: true }).click();
  assert.equal(await scope.inputValue(), "nid:" + ids.join(","));
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize(size);
  await button("Collection tools").click();
  await page.getByRole("button", { name: "Duplicates" }).click();
  await chooseOption(page.getByRole("combobox", { name: "Duplicate field" }), { label: "Back" });
  const toolsScope = page.getByRole("searchbox", {
    name: "Limit duplicate check to an Anki search",
  });
  await toolsScope.fill("tag:plant::fern");
  await toolsScope.press("Enter");
  await page
    .getByRole("table", { name: "Duplicate groups" })
    .getByRole("cell", { name: "2", exact: true })
    .waitFor();
  await button("Card browser").click();
  await page.getByRole("grid", { name: "Cards" }).waitFor();
}
