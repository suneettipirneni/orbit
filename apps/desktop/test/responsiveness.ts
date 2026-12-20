import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { root } from "@orbit/collection";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import {
  browserCardCount,
  seedBrowserLibrary,
} from "../../../packages/collection/test/fixtures/browser-library.ts";
import { browserCommands } from "../../../packages/collection/src/native/browser/index.ts";

// Exercise the production renderer and native engine without opening a user profile.
const directory = await mkdtemp(join(tmpdir(), "orbit-responsiveness-"));
const database = join(directory, "User 1", "collection.anki2");
try {
  {
    using core = openCollection(database, { create: true });
    seedBrowserLibrary(core);
    const browser = browserCommands(core);
    for (const mode of ["cardGridSource", "noteGridSource"] as const) {
      const samples = [];
      for (let page = 0; page < 11; page++) {
        const start = performance.now();
        const data = browser[mode]({ scope: "all", query: "", page, includeRetrievability: false });
        samples.push(performance.now() - start);
        assert.equal(data.total, browserCardCount);
        assert.equal(data.rows.length, 50);
      }
      const warm = samples.slice(1).sort((a, b) => a - b);
      console.log(mode, "first / median subsequent ms", samples[0], (warm[4] + warm[5]) / 2);
    }
  }
  const app = await _electron.launch({
    executablePath: createRequire(import.meta.url)("electron"),
    args: [join(root, "apps/desktop")],
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await (await app.browserWindow(page)).evaluate((win) => win.setContentSize(1360, 900));
    const search = page.getByRole("searchbox", { name: "Find deck" });
    await search.waitFor();
    const rows = page.locator(".queue tbody button[id^=deck-]");
    await rows.first().waitFor();
    console.log(
      "Navigation to populated deck list (ms)",
      await page.evaluate(() =>
        Math.round(performance.getEntriesByName("orbit:library-ready")[0].startTime),
      ),
    );
    const mounted = await rows.count();
    console.log("Mounted decks", mounted);
    assert.ok(mounted < 64);
    console.log(
      "Initial JS bytes",
      await page.evaluate(() =>
        performance
          .getEntriesByType("resource")
          .filter((entry) => entry.name.endsWith(".js"))
          .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0),
      ),
    );
    const requests: string[] = [];
    page.on("request", (req) => {
      if (req.url().endsWith("/api")) requests.push(req.postDataJSON().command);
    });

    // Measure steady-state filter latency independently from startup. The
    // delayed grid check below also exercises typing through a reveal.
    await page.locator(".study-outlook").waitFor();
    await search.click();
    const timings = [];
    for (const query of ["Group 49", "", "Group 19", "", "Group 29", ""]) {
      // Pace independent edits outside the latency measurement.
      await page.waitForTimeout(120);
      if (!query) await page.keyboard.press("ControlOrMeta+a");
      const start = performance.now();
      if (query) await page.keyboard.insertText(query);
      else await page.keyboard.press("Backspace");
      await page.waitForFunction(
        (value) => {
          const visible = document.querySelectorAll(".queue tbody button[id^=deck-]");
          return value
            ? visible.length === 10 && visible[0].textContent?.includes(value)
            : visible.length > 10;
        },
        query,
        { timeout: 1000 },
      );
      timings.push(Math.round(performance.now() - start));
      assert.equal(await search.inputValue(), query);
    }
    console.log("Filter and clear through commit including input dispatch (ms)", timings);
    await search.focus();
    await page.keyboard.press("ArrowUp");
    await page.locator('.queue button[aria-label="Group 499"]:focus').waitFor();
    await search.focus();
    await page.keyboard.press("ArrowDown");
    await page.locator('.queue button[aria-label="Default"]:focus').waitFor();
    requests.length = 0;
    let firstVisit = true;
    const spare = page.locator('body > iframe[sandbox="allow-scripts"]');
    let reserved: Awaited<ReturnType<typeof spare.elementHandle>> | undefined;
    for (const name of ["Card browser", "Deck library", "Card browser"]) {
      const button = page.getByRole("button", { name, exact: true });
      const start = await button.evaluate((el) => {
        const t = performance.now();
        (el as HTMLElement).click();
        return t;
      });
      await (
        name === "Card browser" ? page.locator("[data-browser-row]").first() : rows.first()
      ).waitFor();
      console.log(
        name,
        "to visible rows (ms)",
        Math.round((await page.evaluate(() => performance.now())) - start),
      );
      if (name === "Card browser") {
        assert.equal(
          await search.count(),
          0,
          "The inactive library should be absent from the accessibility tree",
        );
        assert.equal(
          await rows.first().evaluate((row) => {
            row.focus({ preventScroll: true });
            return row.checkVisibility() || row === document.activeElement;
          }),
          false,
          "The inactive library must not accept focus",
        );
        await page
          .frameLocator('.inline-detail iframe[title="Card preview"]')
          .getByText(/^Specimen/)
          .waitFor();
        const check = page.locator("[data-browser-row]").first().getByRole("checkbox");
        assert.equal(
          await check.isChecked(),
          false,
          "A fresh visit must not restore a previous selection",
        );
        const header = page.locator(".card-grid thead .grid-check [role=checkbox]");
        const [heading, cell] = await Promise.all([header.boundingBox(), check.boundingBox()]);
        assert.ok(heading && cell && Math.abs(heading.x - cell.x) <= 1);
        await check.focus();
        await page.keyboard.press("Space");
        await page
          .locator('[data-browser-row] [role="checkbox"][aria-checked=true]')
          .first()
          .waitFor();
        await page.keyboard.press("Space");
        assert.equal(await check.isChecked(), false);
        if (firstVisit) {
          await check.click();
          assert.ok(await check.isChecked());
          reserved = await spare.elementHandle();
          const blank = await reserved.contentFrame();
          assert.ok(blank);
          await blank.locator("#qa").waitFor({ state: "attached" });
          assert.equal(await blank.locator("#qa").textContent(), "");
          firstVisit = false;
        } else {
          assert.ok(reserved);
          assert.ok(
            await reserved.evaluate((el) => !!el.closest(".inline-card-preview")),
            "The next preview should consume the previously empty sandbox",
          );
          await reserved.dispose();
        }
      } else {
        assert.equal(await page.locator(".inline-card-preview iframe").count(), 0);
        await page.locator(".study-outlook").waitFor();
      }
    }
    assert.equal(requests.filter((name) => name === "cardInspector").length, 1);
    assert.equal(requests.filter((name) => name === "browseCardGrid").length, 1);
    assert.ok(!requests.includes("statistics"), "resuming the same library reloaded the outlook");
    // A held details read must be superseded. Verify the actual answer,
    // not just a title which is already available on the grid row.
    const details = page.frameLocator('.inline-detail iframe[title="Card preview"]').locator("#qa");
    await details.waitFor();
    const questions = page.locator("[data-browser-row] button[id^=card-]");
    const third = (await questions.nth(2).innerText()).replace("Specimen", "Observation");
    let releaseDetails!: () => void;
    const held = new Promise<void>((resolve) => {
      releaseDetails = resolve;
    });
    requests.length = 0;
    let block = true;
    await page.route("**/api", async (route) => {
      if (block && route.request().postDataJSON().command === "cardInspector") {
        block = false;
        await held;
      }
      await route.continue();
    });
    try {
      await questions.nth(1).click();
      await page.getByRole("status", { name: "Loading note" }).waitFor();
      await questions.nth(2).click();
      await page.locator(".inline-card-preview").getByRole("button", { name: "Back" }).click();
      await page
        .frameLocator('.inline-detail iframe[title="Card preview"]')
        .getByText(third, { exact: false })
        .waitFor();
    } finally {
      releaseDetails();
    }
    await page.unrouteAll({ behavior: "wait" });
    assert.equal(requests.filter((name) => name === "cardInspector").length, 2);
    assert.ok(!requests.includes("previewCard"), "closed preview followed the selection");
    assert.ok((await details.innerText()).includes(third));
    const sources = page.getByRole("tree", { name: "Browser sources" });
    const items = sources.getByRole("treeitem");
    await items.first().waitFor();
    assert.ok((await items.count()) < 65);
    await sources.locator('[aria-label="Today"]').focus();
    await page.keyboard.press("End");
    await sources.locator('[aria-label="Tags"]:focus').waitFor();
    await page.keyboard.press("Home");
    await sources.locator('[aria-label="Today"]:focus').waitFor();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const home = button("Deck library");
    await home.click();
    // The library opens on the study plan. Select a deck before
    // measuring whether its schedule survives the next round trip.
    await page.locator(".queue #deck-1").click();
    await page.locator(".scheduled-list p").waitFor();
    // Invalidate the opening page. The next visit must issue a fresh read.
    const changed = page.waitForResponse(
      (res) => res.url().endsWith("/api") && res.request().postDataJSON().command === "browseCards",
    );
    await page.evaluate(() => window.dispatchEvent(new Event("orbit:refresh")));
    await changed;
    requests.length = 0;
    await search.fill("Group");
    const viewport = page.locator(".library-column > .content");
    await viewport.evaluate((el) => (el.scrollTop = 5000));
    // The first mounted row depends on overscan. Check the deck that is
    // actually under the pointer in the middle of the scrolled viewport.
    function visibleDeck() {
      const view = document.querySelector(".library-column > .content");
      if (!view || view.scrollTop < 4000) return;
      const bounds = view.getBoundingClientRect();
      const row = document
        .elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)
        ?.closest("tr[data-index]");
      return row?.querySelector("button[id^=deck-]")?.id;
    }
    const midpoint = await (await page.waitForFunction(visibleDeck)).jsonValue();
    let reveal!: () => void;
    const waitForGrid = new Promise<void>((done) => (reveal = done));
    await page.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "browseCardGrid") await waitForGrid;
      return route.continue();
    });
    await button("Card browser").click();
    await page
      .locator(".browser-content")
      .getByRole("status", { name: "Loading cards", exact: true })
      .waitFor();
    await sources.waitFor();
    // A slow first page can resolve mid-keystroke, even at ordinary typing speed.
    const gridSearch = page.locator("#card-search");
    await gridSearch.focus();
    await page.keyboard.type("Spec", { delay: 120 });
    reveal();
    await page.keyboard.type("imen", { delay: 120 });
    assert.equal(await gridSearch.inputValue(), "Specimen");
    assert.ok(await gridSearch.evaluate((input) => input === document.activeElement));
    await page.locator("[data-browser-row]").first().waitFor();
    await page
      .locator(".browser-content")
      .getByRole("status", { name: "Loading cards", exact: true })
      .waitFor({ state: "hidden" });
    await page.unroute("**/api");
    console.log("Verified delayed grid fallback.");
    await search.waitFor({ state: "hidden" });
    await home.click();
    await search.waitFor();
    await page.locator(".scheduled-list p").waitFor();
    assert.ok(!requests.includes("browseCards"), "unchanged schedule was read again");
    assert.ok(!requests.includes("statistics"), "unchanged outlook was read again");
    assert.equal(await search.inputValue(), "Group");
    assert.ok(await viewport.evaluate((el) => el.scrollTop > 4000));
    assert.equal(
      await page.evaluate(visibleDeck),
      midpoint,
      "The same deck should remain under the pointer",
    );
    await button("Clear deck search").click();
    await viewport.evaluate((el) => (el.scrollTop = 0));
    await button("Study Default").waitFor();
    console.log("Deck library retained its filter and scroll position.");

    // The resume optimization is only valid until the collection changes.
    const refreshed = Promise.all(
      ["library", "statistics", "browseCards"].map((command) =>
        page.waitForResponse(
          (res) => res.url().endsWith("/api") && res.request().postDataJSON().command === command,
        ),
      ),
    );
    await page.evaluate(() => window.dispatchEvent(new Event("orbit:refresh")));
    await refreshed;
    console.log("Library reads were reused on resume and invalidated on refresh.");

    // Hold the first write indefinitely. The next intent must abort it, not
    // wait behind it, even while the control still shows its optimistic value.
    requests.length = 0;
    const writes: boolean[] = [];
    let studies = 0;
    let release!: () => void;
    const gate = new Promise<void>((done) => (release = done));
    await page.route("**/api", async (route) => {
      const { command, input } = route.request().postDataJSON();
      if (command === "setSidebar") {
        writes.push(input.collapsed);
        if (writes.length === 1) {
          await gate;
          return route.abort();
        }
        if (writes.length === 3)
          return route.fulfill({ status: 500, json: { error: "Test preference failure" } });
      }
      if (command === "native" && input.action === "study") {
        studies++;
        await gate;
        return route.fulfill({ body: "null", contentType: "application/json" });
      }
      return route.continue();
    });
    const collapse = button("Collapse sidebar");
    const expand = button("Expand sidebar");
    const second = page.waitForResponse(
      (r) => r.url().endsWith("/api") && r.request().postDataJSON().command === "setSidebar",
    );
    await collapse.click();
    await expand.click();
    await second;
    await collapse.waitFor();
    assert.deepEqual(writes, [true, false]);
    assert.ok(!requests.includes("library"));
    await collapse.click();
    await page.getByText("Test preference failure").waitFor();
    await collapse.waitFor();
    console.log("Verified optimistic update, supersession and rollback.");
    const study = button("Study Default");
    const clicked = page.waitForRequest(
      (r) => r.url().endsWith("/api") && r.postDataJSON().command === "native",
    );
    await study.evaluate((el) => {
      (el as HTMLElement).click();
      (el as HTMLElement).click();
    });
    await clicked;
    await page.locator('button[aria-label="Study Default"][aria-busy="true"]:disabled').waitFor();
    release();
    await page.locator('button[aria-label="Study Default"]:enabled').waitFor();
    assert.equal(studies, 1);
    assert.equal(requests.filter((cmd) => cmd === "native").length, 1);
    console.log("Verified same-tick double activation sends one study request.");
    await page.unroute("**/api");
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      // This chart resolves inside its own Suspense boundary. Capturing
      // the whole page here used to lose a search keystroke mid-reveal.
      let reportReady!: () => void;
      const reportGate = new Promise<void>((resolve) => (reportReady = resolve));
      await page.route("**/api", async (route) => {
        if (route.request().postDataJSON().command === "statistics") await reportGate;
        await route.continue();
      });
      await page.reload();
      await search.fill("Def");
      const loading = page.getByRole("status", { name: "Loading study activity", exact: true });
      await loading.scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      assert.ok(await search.evaluate((input) => input === document.activeElement));
      reportReady();
      await page.keyboard.type("ault", { delay: 45 });
      await page.locator(".study-outlook").waitFor();
      await loading.waitFor({ state: "hidden" });
      assert.equal(await search.inputValue(), "Default", reducedMotion);
      assert.ok(await search.evaluate((input) => input === document.activeElement));
      assert.equal(await rows.count(), 1);
      await page.unroute("**/api");
    }
    console.log("Study activity preserved search and focus in both motion settings.");
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
