import { rendererCoverage, electronEntry } from "./renderer-coverage.ts";
import { verifyBrowserAutocomplete } from "./browser-autocomplete.ts";
import { verifyBrowserDuplicates } from "./browser-duplicates.ts";
import { verifyBrowserSearchHistory } from "./browser-search-history.ts";
import { verifyNoteCardInfo } from "./note-card-info.ts";
import { verifyColumnLayout } from "./column-layout.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { python, root } from "@orbit/collection/test-engine";
import { _electron, type ElectronApplication, type Page } from "playwright-core";

async function previewFirstCard(runtime: ElectronApplication, page: Page) {
  const opened = runtime.waitForEvent("window");
  await page.locator(".drawer-footer").getByRole("button", { name: "Preview" }).click();
  const viewer = await opened;
  try {
    await viewer
      .frameLocator('iframe[title="Card content"]')
      .getByText("First specimen", { exact: true })
      .waitFor();
  } finally {
    await viewer.close();
  }
}

const base = await mkdtemp(join(tmpdir(), "orbit-browser-siblings-"));
try {
  const profile = join(base, "User 1");
  await mkdir(profile);
  const path = join(profile, "collection.anki2");
  const fixture: { selection: { noteIds: number[]; cardIds: number[] }; destination: number } =
    JSON.parse(
      execFileSync(
        python,
        [join(root, "packages/collection/test/fixtures/browser-batch.py"), path],
        { encoding: "utf8" },
      ),
    );
  const [forward, reverse] = fixture.selection.cardIds;
  const packaged = process.argv.includes("--packaged");
  const runtime = await _electron.launch({
    executablePath: packaged
      ? join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit")
      : createRequire(import.meta.url)("electron"),
    args: packaged ? [] : [electronEntry],
    env: { ...process.env, ORBIT_DATA_DIR: base } as Record<string, string>,
  });
  try {
    const page = await runtime.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(18000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    await verifyBrowserSearchHistory(page, reverse, fixture.selection.noteIds[0]);
    await verifyBrowserAutocomplete(page);
    await verifyColumnLayout(page);
    await verifyBrowserDuplicates(runtime, page, path, fixture.selection.noteIds);
    const search = page.getByRole("searchbox", { name: "Search cards" });
    await search.fill("cid:" + reverse);
    await search.press("Enter");
    await page.getByText("1 matching card", { exact: true }).waitFor();
    const checkbox = page.locator(".browser-table tbody [role=checkbox]").first();
    await checkbox.check();
    await button("Select notes").click();
    await page.getByText("All 2 selected", { exact: true }).waitFor();
    assert.equal(await search.inputValue(), "nid:" + fixture.selection.noteIds[0]);
    await button("Invert selection").click();
    await page.getByText("Selection cleared.", { exact: true }).waitFor();
    await button("Notes").click();
    await page.getByText("1 matching note", { exact: true }).waitFor();
    await button("First specimen").click();
    await previewFirstCard(runtime, page);
    await verifyNoteCardInfo(runtime, page, forward, reverse);
    await checkbox.check();
    async function openRowMenu() {
      // The result notice can appear before the refresh finishes. The
      // checkbox and context menu share the same pending-action guard.
      await page
        .getByRole("checkbox", { name: "Select First specimen", exact: true, disabled: false })
        .waitFor();
      await button("First specimen").click({ button: "right" });
    }
    await openRowMenu();
    const rowMenu = page.getByRole("menu", { name: "Row actions", exact: true });
    await rowMenu.getByRole("menuitem", { name: "Scheduling", exact: true }).hover();
    await page.getByRole("menuitem", { name: "Change scheduling…" }).click();
    await page.getByText("2 selected cards", { exact: true }).waitFor();
    await button("Tomorrow").click();
    await button("Set due date").click();
    await page.getByText("Set due date for 2 cards.", { exact: true }).waitFor();
    await button("Undo").click();
    await page.getByText("Scheduling change undone.", { exact: true }).waitFor();
    await openRowMenu();
    const menu = page.getByRole("menu", { name: "Row actions", exact: true });
    await menu.getByText("1 note selected", { exact: true }).waitFor();
    await menu.getByRole("menuitem", { name: "Scheduling", exact: true }).click();
    await page.getByRole("menuitem", { name: "Suspend cards", exact: true }).click();
    await page.getByText("Suspended 2 cards.", { exact: true }).waitFor();
    await openRowMenu();
    await menu.getByRole("menuitem", { name: "Move to deck…" }).click();
    await page.getByRole("radio", { name: "Archive", exact: true }).check();
    await button("Move 2 cards").click();
    await page.getByText("Moved 2 cards to Archive.", { exact: true }).waitFor();
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const ids = (sql: string, value: number) =>
        db
          .prepare(sql)
          .all(value)
          .map((row) => row.id);
      const expected = [forward, reverse].sort((a, b) => a - b);
      assert.deepEqual(ids("SELECT id FROM cards WHERE queue=? ORDER BY id", -1), expected);
      assert.deepEqual(
        ids("SELECT id FROM cards WHERE did=? ORDER BY id", fixture.destination),
        expected,
      );
      await button("Undo").click();
      await page.getByText("Deck move undone.", { exact: true }).waitFor();
      assert.deepEqual(
        ids("SELECT id FROM cards WHERE did=? ORDER BY id", fixture.destination),
        [],
      );
      assert.deepEqual(
        ids("SELECT id FROM cards WHERE queue=? ORDER BY id", -1),
        expected,
        "Undoing a deck move must preserve the previous suspend operation",
      );
    } finally {
      db.close();
    }
  } finally {
    await runtime.close();
  }
} finally {
  await rm(base, { recursive: true, force: true });
}
