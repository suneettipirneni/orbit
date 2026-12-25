import { launchDesktop, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";
import { chooseBrowserView } from "./choose-browser-view.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-toolbar-"));
try {
  seedSidebar(join(profile, "User 1", "collection.anki2"));
  const app = await launchDesktop(profile);
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    const window = await app.browserWindow(page);
    async function size(width: number) {
      await window.evaluate((win, width) => win.setContentSize(width, 800), width);
      await page.waitForFunction((width) => innerWidth === width, width);
    }
    await size(1360);
    const libraryControls = [
      page.getByRole("button", { name: "Available only", exact: true }),
      page.locator('.queue-tools [data-slot="input-group"]'),
    ];
    const libraryBounds = await Promise.all(
      libraryControls.map((control) => control.boundingBox()),
    );
    for (const bounds of libraryBounds) {
      assert.ok(bounds);
      assert.equal(bounds.height, 32);
      assert.ok(Math.abs(bounds.y - libraryBounds[0]!.y) <= 1);
    }
    await page.screenshot({ path: "/tmp/orbit-library-toolbar-aligned.png", scale: "css" });
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page.getByRole("button", { name: "Moss", exact: true }).click();
    const moss = page.getByRole("button", { name: "Moss", exact: true });
    const deck = page
      .locator('tbody [data-column="deck"][title="Natural history::Field guide"]')
      .first();
    const leaf = deck.getByText("Field guide", { exact: true });
    await leaf.waitFor();
    assert.ok(await deck.locator(".deck-cover").isVisible(), "Room for the deck cover");
    assert.ok(
      await leaf.evaluate((el) => el.scrollWidth <= el.clientWidth),
      "The subdeck name fits beside the inspector",
    );
    const compact = page.getByRole("button", { name: "Compact rows" });
    const reading = page.getByRole("button", { name: "Reading rows" });
    assert.equal(await compact.getAttribute("aria-pressed"), "true");
    await reading.click();
    await moss.locator(".row-answer").filter({ hasText: "Observed" }).waitFor();
    assert.equal(await moss.getAttribute("aria-pressed"), "true");
    assert.ok((await moss.boundingBox())!.height >= 54);
    await compact.click();
    await moss.locator(".row-answer").waitFor({ state: "detached" });
    assert.equal(await moss.getAttribute("aria-pressed"), "true");
    const interval = page.getByRole("button", { name: "Sort by interval", exact: true });
    await interval.click();
    await page.locator('.card-grid th[data-column="intervalDays"][aria-sort]').waitFor();
    assert.ok(
      await interval
        .locator(".truncate")
        .evaluate((label) => label.scrollWidth <= label.clientWidth),
      "Sort indicator leaves room for the interval label",
    );
    const intervalFilter = page.getByRole("button", { name: "Filter by interval", exact: true });
    await intervalFilter.hover();
    const filterBox = await intervalFilter.boundingBox();
    const direction = await interval.locator("svg").boundingBox();
    assert.ok(
      filterBox && direction && filterBox.x + filterBox.width <= direction.x,
      "The filter must leave the sort direction visible on hover",
    );
    const picker = page.getByRole("combobox", { name: "Browser view", exact: true });
    await picker.waitFor();
    for (const name of ["Filters", "Columns"])
      assert.ok(await page.getByRole("button", { name, exact: true }).isVisible(), name);
    const controls = [
      page.locator('.card-search > [data-slot="input-group"]'),
      picker,
      page.getByRole("button", { name: "Filters", exact: true }),
      page.getByRole("button", { name: "Columns", exact: true }),
    ];
    const geometry = await Promise.all(
      controls.map((control) =>
        control.evaluate((el) => {
          const bounds = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          return { top: bounds.top, height: bounds.height, radius: style.borderRadius };
        }),
      ),
    );
    const [field, ...actions] = geometry;
    for (const control of actions) {
      assert.equal(control.height, 32, JSON.stringify(geometry));
      assert.ok(Math.abs(control.top - actions[0].top) <= 1, JSON.stringify(geometry));
      assert.equal(control.radius, field.radius, JSON.stringify(geometry));
    }
    assert.equal(field.height, 32);
    assert.ok(Math.abs(field.top - actions[0].top) <= 1, "Search and filters share one row");
    const modes = await page.getByRole("group", { name: "Browse by" }).boundingBox();
    assert.ok(modes && modes.y + modes.height <= field.top, "Modes stay in the title bar");
    const cards = page.getByRole("searchbox", { name: "Search cards" });
    await cards.fill('deck:"Natural history" OR deck:Geology tag:survey is:new note:Basic ');
    const expanded = await controls[0].boundingBox();
    assert.ok(expanded && expanded.height > field.height);
    assert.equal((await picker.boundingBox())!.y, actions[0].top);
    await cards.fill("");
    assert.equal(await page.getByRole("textbox", { name: "Filter browser sidebar" }).count(), 0);
    await page
      .locator(".browser-command-bar")
      .screenshot({ path: "/tmp/orbit-toolbar-aligned.png", scale: "css" });
    await page.screenshot({ path: "/tmp/orbit-browser-no-sidebar-filter.png", scale: "css" });
    await chooseBrowserView(page, "new", "cards");
    await page.getByText("5 matching cards", { exact: true }).waitFor({ state: "attached" });
    await size(1800);
    await picker.waitFor();
    const toolbar = await page.locator(".browser-command-bar").boundingBox();
    assert.ok(toolbar && toolbar.height <= 60, JSON.stringify(toolbar));
    assert.match(await picker.innerText(), /New/);
    await size(1360);
    await picker.waitFor();
    assert.match(await picker.innerText(), /New/);
    await page.getByRole("button", { name: "Notes", exact: true }).click();
    await page.getByText("4 matching notes", { exact: true }).waitFor({ state: "attached" });
    const type = page.locator("tbody").getByText("Basic (and reversed card)", { exact: true });
    await type.waitFor();
    assert.ok(
      await type.evaluate((el) => el.scrollWidth <= el.clientWidth),
      "The reversed note type fits",
    );
    const search = page.getByRole("searchbox", { name: "Search notes" });
    await search.fill("Moss");
    await search.press("Enter");
    await page.getByText("1 matching note", { exact: true }).waitFor({ state: "attached" });
    await size(1800);
    await chooseBrowserView(page, "all", "notes");
    await size(1360);
    assert.equal(await search.inputValue(), "Moss");
    await page.getByText("1 matching note", { exact: true }).waitFor({ state: "attached" });
    assert.match(await picker.innerText(), /All/);
    console.log("Responsive toolbar and Cards/Notes search/view retention verified.");
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
