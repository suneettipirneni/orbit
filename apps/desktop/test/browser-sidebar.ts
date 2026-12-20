import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { expandSidebar } from "./expand-sidebar.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";
import { verifySidebarManagement } from "./sidebar-management.ts";
import { verifySidebarDrag } from "./sidebar-drag.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-browser-sidebar-"));
try {
  await mkdir(join(profile, "User 1"));
  const ids = seedSidebar(join(profile, "User 1", "collection.anki2"), true);
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const tree = page.getByRole("tree", { name: "Browser sources" });
    const item = (name: string) => tree.getByRole("treeitem", { name, exact: true });
    const search = page.locator("#card-search");
    async function notes(...expected: number[]) {
      await page.waitForFunction(
        (ids) =>
          JSON.stringify(
            [...document.querySelectorAll<HTMLElement>("tr[data-browser-row]")]
              .map((el) => Number(el.dataset.browserRow))
              .sort(),
          ) === JSON.stringify(ids),
        expected.sort(),
      );
    }
    async function native(id: string) {
      assert.ok(
        await app.evaluate(({ Menu }, id) => {
          const item = Menu.getApplicationMenu()?.getMenuItemById("browser-go-" + id);
          if (!item?.enabled) return false;
          item.click();
          return true;
        }, id),
        "Enabled Go command " + id,
      );
    }
    await button("Card browser").click();
    await tree.waitFor();
    await button("Notes").click();
    await notes(ids.moss, ids.fern, ids.shale, ids.quartz);
    await item("Natural history").click();
    await notes(ids.moss, ids.fern);
    await item("Natural history").press("ArrowRight");
    await item("Field guide").waitFor();
    await item("Tags").click();
    await item("survey").press("ArrowRight");
    await item("plot_1").click({ modifiers: ["ControlOrMeta"] });
    await notes(ids.moss);
    await item("Geology").click({ modifiers: ["ControlOrMeta", "Shift"] });
    await notes(ids.shale);
    await item("plot_1").click({ modifiers: ["Alt"] });
    await notes(ids.fern, ids.quartz);
    await item("Field guide").click({ modifiers: ["Shift"] });
    await notes(ids.moss, ids.fern, ids.quartz);
    await item("Saved searches").click();
    await item("Field observations").click();
    await notes(ids.moss, ids.fern);
    await item("Geology").waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Filter browser sidebar" }).count(), 0);
    await notes(ids.moss, ids.fern);
    await item("Note types").press("ArrowRight");
    await item("Basic (and reversed card)").press("ArrowRight");
    await item("Card 2").click();
    await notes(ids.quartz);
    await button("Cards").click();
    await page.getByText("1 matching card", { exact: true }).waitFor();
    assert.match(await search.inputValue(), /card:2/);
    await page.getByRole("grid", { name: "Cards" }).waitFor();
    await item("Natural history").waitFor();
    await expandSidebar(page);
    await item("Geology").click();
    await page.getByText("3 matching cards", { exact: true }).waitFor();
    await button("Notes").click();
    await notes(ids.shale, ids.quartz);
    await expandSidebar(page);
    await item("Field observations").click();
    await notes(ids.moss, ids.fern);
    const field = await search.boundingBox();
    assert.ok(
      field && field.width >= 140,
      "The active search has reading room next to the inspector: " + JSON.stringify(field),
    );
    await verifySidebarManagement(page);
    await verifySidebarDrag(page);
    const screenshots = process.env.ORBIT_SCREENSHOT_DIR;
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await page.screenshot({
        path: join(screenshots, "browser-sidebar.png"),
        scale: "css",
        animations: "disabled",
      });
    }
    await button("Collapse sidebar").click();
    await tree.waitFor({ state: "hidden" });
    await native("sidebar");
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "treeitem");
    const win = await app.browserWindow(page);
    await win.evaluate((w) => w.setContentSize(390, 720));
    await page.waitForFunction(() => innerWidth === 390);
    await search.press("ControlOrMeta+Alt+L");
    await tree.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "treeitem");
    await expandSidebar(page);
    await item("plot_1").waitFor();
    if (screenshots)
      await page.screenshot({
        path: join(screenshots, "filter-sidebar-390.png"),
        scale: "css",
        animations: "disabled",
      });
    await item("plot_1").click();
    await tree.waitFor({ state: "hidden" });
    await notes(ids.moss, ids.shale);
    await search.press("ControlOrMeta+Alt+L");
    await tree.waitFor();
    await item("plot_1").waitFor();
    assert.equal(await item("plot_1").count(), 1);
    console.log(
      "Packaged search tree passed for deck descendants, literal tags, saved searches, reverse templates, both modes, all four search modifiers and native/keyboard focus at desktop and compact widths.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
