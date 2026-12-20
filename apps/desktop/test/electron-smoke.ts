import { rendererCoverage, electronEntry } from "./renderer-coverage.ts";
import { chooseBrowserView } from "./choose-browser-view.ts";
import { verifyWindowFrame } from "./window-frame.ts";
import { verifyEarlySummary } from "./study-summary-window.ts";
import { verifyNoteTypeConversion } from "./note-type-conversion.ts";
import { verifyNoteCopy } from "./note-copy.ts";
import { verifyNoteMarks } from "./note-marks.ts";
import { verifyDailyLimits } from "./deck-limits.ts";
import {
  verifyCompactInspector,
  verifyLongerHistory,
  verifyLongQuestion,
} from "./inspector-density.ts";
import { verifyBrowserInspection } from "./browser-inspection.ts";
import { verifyCollectionHistory, verifyNoteHistory } from "./collection-history.ts";
import { verifyNoteTags } from "./note-tags.ts";
import {
  verifyPreviewNavigation,
  verifyCheckedPreview,
  scheduleSnapshot,
} from "./preview-navigation.ts";
import { checkType } from "./type-audit.ts";
import { verifyStockControls } from "./stock-controls.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { _electron } from "playwright-core";
import { root, python } from "@orbit/collection/test-engine";

const directory = await mkdtemp(join(tmpdir(), "orbit-electron-"));
const profile = join(directory, "User 1");
await mkdir(profile);
execFileSync(python, [
  join(root, "apps/desktop/test/fixtures/filtered_collection.py"),
  join(profile, "collection.anki2"),
  "--study-history",
]);
const schedule = scheduleSnapshot(profile);
const executablePath: string = createRequire(import.meta.url)("electron");
for (const phase of ["exercise", "restart"] as const) {
  const runtime = await _electron.launch({
    colorScheme: null,
    executablePath,
    args: [electronEntry],
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
    timeout: 25000,
  });
  try {
    const page = await runtime.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(18000);
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    assert.ok(await runtime.evaluate(() => process.versions.electron));
    if (phase === "restart") {
      await page.getByRole("button", { name: "Expand sidebar", exact: true }).waitFor();
      await verifyWindowFrame(page);
      const profileButton = page.getByRole("button", { name: /switch profile/i });
      if (process.platform === "darwin") {
        const focused = await profileButton.evaluate((button) => {
          button.focus();
          return document.activeElement === button;
        });
        assert.equal(focused, false, "Hidden sidebar must not receive keyboard focus");
        await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
        await profileButton.waitFor();
        await verifyWindowFrame(page);
      } else {
        assert.ok(
          await page.getByRole("button", { name: "Search workspace" }).locator("kbd").isHidden(),
        );
        assert.ok(await profileButton.isVisible());
      }
      continue;
    }
    await checkType(page, [
      // The workspace identity now shares one compact breadcrumb/action bar.
      [".workspace-path h1", 15, 22, 550],
      ['.workspace-path h1 [aria-current="page"]', 15, 22, 550],
      [".metric-today strong", 20, 26, 550],
      [".queue .panel-heading h2", 18, 24, 600],
    ]);
    await verifyWindowFrame(page);
    await verifyStockControls(page, directory);
    await verifyEarlySummary(runtime, page);
    await verifyCollectionHistory(page, runtime);
    await page.keyboard.press("Control+k");
    const finder = page.getByRole("dialog", { name: "Search workspace" });
    await finder.getByRole("combobox").fill("Statistics");
    await finder.getByRole("option", { name: "Statistics", exact: true }).waitFor();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Statistics", exact: true }).waitFor();
    await page.getByRole("button", { name: "Deck library", exact: true }).click();
    await page.getByRole("button", { name: "Astronomy", exact: true }).click();
    await runtime.evaluate(({ Menu }) => {
      const item = Menu.getApplicationMenu()
        ?.items.find((item) => item.label === "File")
        ?.submenu?.items.find((item) => item.label === "Export…");
      if (!item) throw Error("Missing File menu export action");
      item.click();
    });
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await verifyDailyLimits(page, runtime, directory);
    await page.getByRole("figure", { name: "Scheduled reviews by day" }).waitFor();
    await page
      .getByRole("button", { name: /^Browse card:/ })
      .first()
      .waitFor();
    const plot = page.getByRole("figure", { name: "Scheduled reviews by day" });
    const days = plot.getByRole("img");
    await days.first().focus();
    await page.keyboard.press("ArrowRight");
    assert.ok(await days.nth(1).evaluate((el) => document.activeElement === el));
    const label = await days.nth(1).getAttribute("aria-label");
    await page.locator('[data-slot="tooltip-content"]').filter({ hasText: label! }).waitFor();
    await page.screenshot({ path: join(directory, "library.png") });
    await runtime.evaluate(({ Menu }) => {
      const action = Menu.getApplicationMenu()?.getMenuItemById("open-delete-deck");
      if (!action?.enabled)
        throw Error("Delete Selected Deck must be available for the selected deck");
      action.click();
    });
    await page.getByText("Cards to delete", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: /^Browse card:/ })
      .first()
      .click();
    await page.getByText("1 matching card", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Deck library", exact: true }).click();
    await runtime.evaluate(({ Menu }) => {
      const action = Menu.getApplicationMenu()
        ?.items.find((i) => i.label === "Workspace")
        ?.submenu?.items.find((i) => i.label === "Card Browser");
      if (!action) throw Error("Missing menu");
      action.click();
    });
    await page.getByText("28 matching cards", { exact: true }).waitFor();
    const gridQuestion = page.getByRole("grid").locator("tbody th button").first();
    await gridQuestion.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
    await page.getByText("All 28 selected", { exact: true }).waitFor();
    await page.locator("#export-selection").waitFor({ state: "attached" });
    await runtime.evaluate(({ Menu }) => {
      const action = Menu.getApplicationMenu()?.getMenuItemById("export-selection");
      if (!action?.enabled) throw Error("Export Selection must be available for checked cards");
      action.click();
    });
    const selectionExport = page.getByRole("dialog", { name: "Export selection" });
    await selectionExport.getByText("28 selected cards").waitFor();
    await selectionExport.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("button", { name: "Clear selection" }).click();
    await page
      .getByRole("button", { name: "What does stellar parallax measure?", exact: true })
      .click();
    await page.getByRole("heading", { name: "Review history", exact: true }).waitFor();
    const checkInspectorType = async () => {
      const prompt = page.frameLocator('iframe[title="Card preview"]').locator("#qa");
      await prompt.getByText("What does stellar parallax measure?", { exact: true }).waitFor();
      assert.equal(await prompt.evaluate((el) => getComputedStyle(el).fontSize), "16px");
      await checkType(page, [['section[aria-label="Review history"] h3', 13, 20, 550]]);
    };
    await checkInspectorType();
    const widths = await page.locator(".grid-scroll").evaluate((el) => {
      const cell = el.querySelector("tbody [data-column=question]")!;
      const deck = el.querySelector("tbody [data-column=deck] > span")!;
      return {
        overflow: el.scrollWidth - el.clientWidth,
        question: cell.getBoundingClientRect().width,
        deckClipped: deck.scrollWidth > deck.clientWidth,
      };
    });
    assert.ok(
      widths.overflow <= 1 && widths.question >= 275 && !widths.deckClipped,
      JSON.stringify(widths),
    );
    const checkboxColumn = page.locator(".card-grid .grid-check [role=checkbox]");
    const headerCheck = (await checkboxColumn.nth(0).boundingBox())!;
    const rowCheck = (await checkboxColumn.nth(1).boundingBox())!;
    assert.ok(Math.abs(headerCheck.x - rowCheck.x) <= 1, "Align select-all with row checkboxes");
    await page.screenshot({ path: join(directory, "browser.png") });
    const popup = runtime.waitForEvent("window", { timeout: 12000 });
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const viewer = await popup;
    viewer.setDefaultTimeout(12000);
    viewer.on("pageerror", (error) => console.error(error.message));
    await viewer
      .frameLocator('iframe[title="Card content"]')
      .getByText("What does stellar parallax measure?", { exact: true })
      .waitFor()
      .catch(async (error) => {
        throw new Error("Preview front: " + (await viewer.locator("body").innerText()), {
          cause: error,
        });
      });
    await verifyWindowFrame(viewer, "preview");
    await viewer.getByRole("button", { name: "Show back" }).click();
    await viewer
      .frameLocator('iframe[title="Card content"]')
      .getByText("Apparent displacement as Earth orbits the Sun.", { exact: false })
      .waitFor();
    await viewer.screenshot({ path: join(directory, "preview.png") });
    await verifyPreviewNavigation(page, viewer, "What does stellar parallax measure?");
    await viewer.close();
    await verifyCheckedPreview(page, runtime);
    const workspace = await runtime.browserWindow(page);
    await workspace.evaluate((win) => win.setContentSize(320, 640));
    await page.waitForFunction(
      () => innerWidth === 320 && !document.querySelector(".inline-detail"),
    );
    const question = page.getByRole("button", {
      name: "What does stellar parallax measure?",
      exact: true,
    });
    if (
      !(await page.getByRole("dialog", { name: "What does stellar parallax measure?" }).isVisible())
    )
      await question.click();
    const detail = page.getByRole("dialog", { name: "What does stellar parallax measure?" });
    await detail.getByRole("button", { name: "Edit note" }).waitFor();
    await page.waitForFunction(() => {
      const footer = document
        .querySelector(".detail-drawer .drawer-footer")
        ?.getBoundingClientRect();
      return !!footer && footer.right <= innerWidth + 1 && footer.bottom <= innerHeight + 1;
    });
    await checkInspectorType();
    await verifyCompactInspector(detail);
    await page.screenshot({ path: join(directory, "compact.png") });
    await page.screenshot({ path: join(directory, "inspector-1x.png"), scale: "css" });
    await workspace.evaluate((win) => win.setContentSize(390, 720));
    await page.waitForFunction(() => innerHeight === 720);
    await verifyCompactInspector(detail);
    await page.screenshot({ path: join(directory, "inspector-phone.png"), scale: "css" });
    await workspace.evaluate((win) => win.setContentSize(320, 360));
    await page.waitForFunction(() => innerHeight === 360);
    await verifyCompactInspector(detail);
    await page.screenshot({ path: join(directory, "inspector-short.png"), scale: "css" });
    await verifyLongQuestion(page, runtime);
    await detail.getByRole("button", { name: "Close details" }).click();
    await workspace.evaluate((win) => win.setContentSize(1280, 800));

    await verifyBrowserInspection(page, directory);
    await verifyLongerHistory(page);
    await verifyNoteHistory(page, runtime);
    await verifyNoteTags(page, runtime, directory);
    await verifyNoteCopy(page, runtime, directory);
    await verifyNoteMarks(page, runtime, directory);
    await verifyNoteTypeConversion(page, runtime, directory);
    await chooseBrowserView(page, "new", "cards");
    await page.getByRole("grid").locator("tbody tr").first().waitFor();
    assert.equal(
      await page.getByRole("grid").locator("tbody tr .grid-state").first().innerText(),
      "New",
    );
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).waitFor();
  } finally {
    await runtime.close();
  }
}
assert.deepEqual(
  scheduleSnapshot(profile),
  schedule,
  "Preview must preserve cards and review history",
);
console.log(
  "Electron workspace, native menu, preview flip and profile restart verified.",
  directory,
);
