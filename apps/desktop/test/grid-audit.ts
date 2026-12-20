import { scrollBrowser } from "./scroll-browser.ts";
import { chooseOption } from "./choose-option.ts";
import { verifyNoteGrid } from "./note-grid-audit.ts";
import { verifyRowContextMenu } from "./row-context-menu.ts";
import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyGrid(page: Page, directory: string) {
  const grid = page.getByRole("grid", { name: "Cards" });
  const rows = grid.locator("tbody tr[data-browser-row]");
  await page.setViewportSize({ width: 1420, height: 830 });
  await grid.waitFor();
  const due = grid.locator('thead [data-column="due"]');
  const sortDue = grid.getByRole("button", { name: "Sort by due" });
  if (!(await due.getAttribute("aria-sort"))) await sortDue.click();
  if ((await due.getAttribute("aria-sort")) === "ascending") await sortDue.click();
  await grid.locator('th[data-column="due"][aria-sort="descending"]').waitFor();
  const firstResult = page.getByRole("button", { name: "First result", exact: true });
  if (await firstResult.isEnabled()) await firstResult.click();
  await scrollBrowser(page, "start");
  await grid.getByRole("button", { name: "Specimen 51", exact: true }).waitFor();
  await page.locator('thead [data-column="tags"]').hover();
  await page.getByRole("button", { name: "Filter by tags" }).click();
  const quick = page.getByRole("dialog", { name: "Filter by tags" });
  await quick.getByRole("heading", { name: "Tag", exact: true }).waitFor();
  await quick.getByRole("combobox", { name: "Value" }).fill("samples");
  await page.getByRole("option", { name: "fieldwork::samples::stone", exact: true }).waitFor();
  await page.screenshot({ path: join(directory, "tag-suggestions.png"), animations: "disabled" });
  await page.getByRole("option", { name: "fieldwork::samples", exact: true }).click();
  await quick.getByRole("button", { name: "Apply filter" }).click();
  await page.getByText("1 matching card", { exact: true }).waitFor();
  await grid.getByRole("button", { name: "Specimen 0", exact: true }).waitFor();
  const search = page.getByRole("searchbox", { name: "Search cards" });
  await page.locator('thead [data-column="deck"]').hover();
  await page.getByRole("button", { name: "Filter by deck" }).click();
  const deck = page.getByRole("dialog", { name: "Filter by deck" });
  await deck.getByLabel("Value", { exact: true }).fill("archive");
  await page.getByRole("option", { name: "Fieldwork::Archive", exact: true }).click();
  await deck.getByRole("button", { name: "Apply filter" }).click();
  await page.getByText("No cards match this search.").waitFor();
  await search.fill("tag:batch-audit");
  await search.press("Enter");
  await page.getByText("52 matching cards").waitFor();
  await verifyRowContextMenu(page);
  await verifyNoteGrid(page);
  await grid.locator('tbody [data-column="tags"] .grid-tags').first().waitFor();
  await page.getByRole("button", { name: "Sort by tags" }).click();
  await grid.locator('[data-column="tags"][aria-sort="ascending"]').waitFor();
  const trigger = page.getByRole("button", { name: "Columns", exact: true });
  await trigger.click();
  const answer = page.getByRole("menuitemcheckbox", { name: "Answer", exact: true });
  const created = page.getByRole("menuitemcheckbox", { name: "Created", exact: true });
  await answer.click();
  await created.click();
  await page.keyboard.press("Escape");
  const closeDetails = page.getByRole("button", { name: "Close details", exact: true });
  await closeDetails.click();
  await page.getByRole("button", { name: "Sort by created" }).click();
  await grid.locator('[data-column="noteCrt"][aria-sort="ascending"]').waitFor();
  assert.ok((await rows.first().locator('[data-column="answer"]').innerText()).trim());
  assert.ok((await rows.first().locator('[data-column="noteCrt"]').innerText()).trim());
  assert.equal(await closeDetails.count(), 0);
  await trigger.click();
  await answer.click();
  await created.click();
  await page.getByRole("menuitemcheckbox", { name: "Reviews", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Note type", exact: true }).click();
  await page.screenshot({ path: join(directory, "grid-columns.png") });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Sort by reviews" }).click();
  await grid.locator('[data-column="reviews"][aria-sort="ascending"]').waitFor();
  // Sorting retains the inspected card and can scroll the virtual window.
  // Anchor the range at the start of the results, not the first mounted row.
  await page.getByText("52 results", { exact: true }).waitFor();
  if (await firstResult.isEnabled()) await firstResult.click();
  await scrollBrowser(page, "start");
  const question = grid.locator('tr[data-index="0"] [data-column="question"] button');
  await question.click({ trial: true });
  await question.focus();
  await question.and(page.locator(':focus[tabindex="0"]')).waitFor();
  await page.keyboard.press("Shift+ArrowRight");
  // A virtual row can defer focus until its next layout pass.
  const range = grid.locator("[data-range=true]");
  await range.nth(1).and(page.locator(":focus-within")).waitFor();
  await page.keyboard.press("Shift+ArrowDown");
  await range.nth(3).waitFor();
  assert.equal(await range.count(), 4);
  const copied = await page.evaluate(() => {
    const data = new DataTransfer();
    document.activeElement!.dispatchEvent(
      new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data }),
    );
    return data.getData("text/plain");
  });
  assert.equal(copied.split("\n").length, 2);
  assert.ok(copied.split("\n").every((line) => line.split("\t").length === 2));
  await page.screenshot({ path: join(directory, "grid-range.png") });
  const viewport = grid.locator("..");
  const header = grid.locator("thead th").first();
  const headerTop = await header.evaluate((el) => el.getBoundingClientRect().top);
  await viewport.evaluate((el) => (el.scrollTop = 250));
  assert.ok(
    Math.abs(headerTop - (await header.evaluate((el) => el.getBoundingClientRect().top))) < 1,
  );
  await scrollBrowser(page, "start");
  await page.keyboard.press("Escape");
  // Virtualization can change the mounted row offsets between clicks.
  await grid.locator('tr[data-index="1"]').getByRole("checkbox").click();
  await grid
    .locator('tr[data-index="4"]')
    .getByRole("checkbox")
    .click({ modifiers: ["Shift"] });
  await page.getByText("4 selected", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Invert selection" }).click();
  await page.getByText("48 selected", { exact: true }).waitFor();
  assert.equal(await rows.nth(1).getByRole("checkbox").isChecked(), false);
  await scrollBrowser(page, "end", 52);
  assert.equal(await rows.nth(1).getByRole("checkbox").isChecked(), true);
  await scrollBrowser(page, "start");
  await page.getByRole("button", { name: "Clear selection" }).click();
  const filter = page.getByRole("button", { name: /^Filters/ });
  await filter.click();
  const dialog = page.getByRole("dialog", { name: "Filters", exact: true });
  await dialog.getByRole("button", { name: "Condition group", exact: true }).click();
  const nested = dialog.locator(".nested-group");
  await chooseOption(nested.getByLabel("Match conditions"), "any");
  await chooseOption(nested.getByLabel("Column", { exact: true }), "tag");
  await nested.getByLabel("Value", { exact: true }).fill("batch");
  await page.setViewportSize({ width: 390, height: 640 });
  const suggestion = page
    .getByRole("listbox")
    .getByRole("option", { name: "batch-audit", exact: true });
  await suggestion.scrollIntoViewIfNeeded();
  const optionBox = await suggestion.boundingBox();
  assert.ok(optionBox && optionBox.x >= 0 && optionBox.x + optionBox.width <= 390);
  await suggestion.click();
  await page.setViewportSize({ width: 1420, height: 830 });
  await nested.getByRole("button", { name: "Condition", exact: true }).click();
  await chooseOption(nested.getByLabel("Column", { exact: true }).last(), "reps");
  await chooseOption(nested.getByLabel("Operator", { exact: true }).last(), "gt");
  await nested.getByLabel("Value", { exact: true }).last().fill("3");
  await page.screenshot({ path: join(directory, "grid-filters.png") });
  await dialog.getByRole("button", { name: "Apply filters" }).click();
  await page.getByText("52 matching cards").waitFor();
  assert.match(
    await page.getByRole("searchbox", { name: "Search cards" }).inputValue(),
    /is:new.* OR prop:reps>3/,
  );
  await filter.click();
  const tag = nested.getByLabel("Value", { exact: true }).first();
  await tag.click();
  await tag.fill("absent-tag");
  await page.getByText("No matching tags", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Apply filters" }).click();
  await page.getByText("No cards match this search.").waitFor();
  await filter.click();
  await dialog.getByRole("button", { name: "Clear filters" }).click();
  await dialog.getByRole("button", { name: "Apply filters" }).click();
  assert.equal(
    await page.getByRole("searchbox", { name: "Search cards" }).inputValue(),
    "tag:batch-audit",
  );
  await page.setViewportSize({ width: 390, height: 640 });
  await grid.waitFor();
  const frozen = rows.first().locator('[data-column="question"]');
  const left = await frozen.evaluate((el) => el.getBoundingClientRect().left);
  await grid.locator("..").evaluate((el) => (el.scrollLeft = el.scrollWidth));
  assert.ok(Math.abs(left - (await frozen.evaluate((el) => el.getBoundingClientRect().left))) <= 1);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: join(directory, "grid-compact-pinned.png") });
  await grid.locator("..").evaluate((el) => (el.scrollLeft = 0));
  await trigger.click();
  await page.getByRole("menuitemcheckbox", { name: "Note type", exact: true }).click();
  await page.getByRole("menuitemcheckbox", { name: "Reviews", exact: true }).click();
  await page.keyboard.press("Escape");
}
