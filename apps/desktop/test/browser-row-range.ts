import { rendererCoverage, electronEntry } from "./renderer-coverage.ts";
import { openCollection } from "@orbit/anki.js";
import { rangeScroll } from "./browser-range-scroll.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type Page } from "playwright-core";
import { root } from "@orbit/collection";

async function seed(path: string) {
  using core = openCollection(path, { create: true });
  for (let i = 0; i < 116; i++) {
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", {
      val: i % 7 === 0 ? "Basic (and reversed card)" : "Basic",
    });
    const note = core.invoke<{ fields: string[]; tags: string[] }>("NewNote", { ntid });
    note.fields = ["Specimen " + String((i * 37) % 116).padStart(3, "0"), "Field record " + i];
    note.tags = [i % 11 ? "range-audit" : "other"];
    core.invoke("AddNote", { note, deckId: 1 });
  }
}

async function verifyRanges(page: Page, mode: "Cards" | "Notes") {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button(mode).click();
  const search = page.getByRole("searchbox", { name: "Search " + mode.toLowerCase() });
  await search.fill("tag:range-audit");
  await search.press("Enter");
  const grid = page.getByRole(mode === "Cards" ? "grid" : "table", { name: mode });
  const rows = grid.locator("tbody tr[data-browser-row]");
  await page.getByText(new RegExp("matching " + mode.toLowerCase() + "$")).waitFor();
  const sortButton = button(mode === "Cards" ? "Sort by due" : "Sort by sort field");
  await sortButton.click();
  await grid.locator('th[aria-sort="ascending"]').waitFor();
  if (mode === "Notes") {
    await sortButton.click();
    await grid.locator('th[aria-sort="descending"]').waitFor();
  }
  const alignment = await grid.evaluate((table) => {
    const row = table.querySelector("tr[data-browser-row]")!;
    const header = table.querySelector("thead")!;
    const left = (parent: Element, selector: string) =>
      parent.querySelector(selector)!.getBoundingClientRect().left;
    return {
      checkbox: left(header, '[role="checkbox"]') - left(row, '[role="checkbox"]'),
      title: left(header, "th:nth-child(2) .truncate") - left(row, ".browser-row-title"),
    };
  });
  assert.deepEqual(
    alignment,
    { checkbox: 0, title: 0 },
    mode + " headings line up with their rows",
  );
  const { read: readPages, row } = rangeScroll(page, rows);
  const check = async (id: number) => (await row(id)).getByRole("checkbox");
  const ids = await readPages(false);
  assert.equal(ids.length, mode === "Cards" ? 120 : 105, `${mode} result traversal`);
  await (await check(ids[0])).check();
  const selectedRow = await row(ids[0]);
  const [highlight, first, second] = await selectedRow.evaluate((selected) => {
    const fill = (row: Element) => getComputedStyle(row.children[1]).backgroundColor;
    return [
      selected,
      ...Array.from(
        selected.parentElement!.querySelectorAll(
          'tr[data-browser-row]:not([data-state="selected"]):not([data-inspected])',
        ),
      ).slice(0, 2),
    ].map(fill);
  });
  assert.ok(first && second, "Expected two unselected rows");
  assert.equal(first, second, "Unselected rows share a uniform surface");
  assert.notEqual(highlight, first, "Selection stands out from the table");
  await (await check(ids[45])).check();
  if (mode === "Cards") await (await check(ids[103])).click({ modifiers: ["Shift"] });
  else await (await row(ids[103])).locator("th[scope=row] button").press("Shift+Space");
  await page.getByText("60 selected", { exact: true }).waitFor();
  assert.equal(
    await page.getByRole("dialog").count(),
    0,
    "Extending a range keeps focus in the browser",
  );
  assert.deepEqual(await readPages(true), [ids[0], ...ids.slice(45, 104)]);

  // Make the last row the new anchor. Shift onto an already checked row on
  // an earlier window to clear the inclusive interval in the reverse direction.
  await (await check(ids.at(-1)!)).check();
  if (mode === "Cards")
    await (await row(ids[48])).locator("[data-column=question] button").press("Shift+Space");
  else await (await check(ids[48])).click({ modifiers: ["Shift"] });
  await page.getByText("4 selected", { exact: true }).waitFor();
  assert.deepEqual(await readPages(true), [ids[0], ...ids.slice(45, 48)]);

  await button("Clear selection").click();
  await (await check(ids[50])).press("Shift+Space");
  await page.getByText("1 selected", { exact: true }).waitFor();
  assert.deepEqual(await readPages(true), [ids[50]]);
  await button("Clear selection").click();

  // Sort again with an existing anchor. Its ID now lives in a different window.
  await (await check(ids[2])).check();
  await sortButton.click();
  await grid
    .locator(mode === "Cards" ? 'th[aria-sort="descending"]' : 'th[aria-sort="ascending"]')
    .waitFor();
  const reordered = await readPages(false);
  const anchor = reordered.indexOf(ids[2]);
  assert.ok(anchor >= 50);
  await (await check(reordered[1])).press("Shift+Space");
  const expected = reordered.slice(1, anchor + 1);
  await page.getByText(expected.length + " selected", { exact: true }).waitFor();
  await (await row(reordered[1])).locator("th[scope=row]").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Row actions", exact: true });
  await menu
    .getByText(expected.length + " " + mode.toLowerCase() + " selected", { exact: true })
    .waitFor();
  if (mode === "Cards") {
    await menu.getByRole("menuitem", { name: "Flag", exact: true }).press("ArrowRight");
    await page.getByRole("menuitem", { name: "Blue", exact: true }).click();
    await page.getByText("Flagged " + expected.length + " cards.", { exact: true }).waitFor();
  } else {
    await menu.getByRole("menuitem", { name: "Edit tags…", exact: true }).click();
    await page.getByLabel("Tags to add").fill("range-checked");
    await button("Add tags").click();
    await page
      .getByText("Updated tags on " + expected.length + " notes.", { exact: true })
      .waitFor();
  }
  await search.fill(mode === "Cards" ? "flag:4" : "tag:range-checked");
  await search.press("Enter");
  await page
    .getByText(expected.length + " matching " + mode.toLowerCase(), { exact: true })
    .waitFor();
  assert.deepEqual(new Set(await readPages(false)), new Set(expected));
}

const dir = await mkdtemp(join(tmpdir(), "orbit-browser-range-"));
try {
  const profile = join(dir, "User 1");
  await mkdir(profile);
  await seed(join(profile, "collection.anki2"));
  const packaged = process.argv.includes("--packaged");
  const app = await _electron.launch({
    executablePath: packaged
      ? join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit")
      : createRequire(import.meta.url)("electron"),
    args: packaged ? [] : [electronEntry],
    env: { ...process.env, ORBIT_DATA_DIR: dir } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(12000);
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await verifyRanges(page, "Cards");
    await page.setViewportSize({ width: 390, height: 720 });
    await verifyRanges(page, "Notes");
    console.log(
      "Verified cross-viewport ranges, reverse deselection, re-sorting and bulk row-menu actions in desktop Cards and compact Notes.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
