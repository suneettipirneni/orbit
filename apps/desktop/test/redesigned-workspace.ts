import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import { verifyDeckCustomizer } from "./deck-customizer.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";
import { verifySidebarMaterial, verifyWindowFrame } from "./window-frame.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-redesign-workspace-"));
try {
  seedSidebar(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    colorScheme: null,
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    const window = await app.browserWindow(page);
    await window.evaluate((win) => win.setContentSize(1360, 800));
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    assert.equal(await page.locator(".inline-detail").count(), 0);
    await verifyWindowFrame(page);
    if (process.platform === "darwin") {
      await window.evaluate((win) => win.setContentSize(1360, 500));
      await page.waitForFunction(() => innerHeight === 500);
      const underlap = await page.locator(".library-column > .content").evaluate((viewport) => {
        viewport.scrollTop = 80;
        const toolbar = viewport.querySelector(".workspace-path")!.getBoundingClientRect();
        const plan = viewport.querySelector(".library-plan")!.getBoundingClientRect();
        viewport.scrollTop = 0;
        return toolbar.top === viewport.getBoundingClientRect().top && plan.top < toolbar.bottom;
      });
      assert.ok(underlap, "The library scrolls beneath its fixed toolbar");
      await window.evaluate((win) => win.setContentSize(1360, 800));
      await page.waitForFunction(() => innerHeight === 800);
    }
    const appearance = (mode: string) => page.locator('html[data-theme="' + mode + '"]').waitFor();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    // Read the NSVisualEffectView itself. Chromium's color scheme can be correct
    // even if the material behind the transparent renderer is still inherited.
    async function verifyNativeAppearance(mode: string) {
      if (process.platform !== "darwin") return;
      const actual = await window.evaluate(
        (win, sourceRoot) => {
          const require = process
            .getBuiltinModule("module")
            .createRequire(sourceRoot || process.resourcesPath + "/app/package.json");
          return require("./apps/desktop/dist/orbit-sidebar.node")(win.getNativeWindowHandle());
        },
        process.env.ORBIT_COVERAGE ? join(import.meta.dirname, "../../../package.json") : "",
      );
      assert.equal(actual, mode === "System" ? "system" : "NSAppearanceNameVibrant" + mode);
    }
    await appearance("light");
    await verifyNativeAppearance("Light");
    await button("New").click();
    await page.getByRole("menuitem", { name: "Add note" }).click();
    const editor = page.getByRole("dialog", { name: "Add note" });
    await editor.getByRole("button", { name: "Cancel" }).click();
    await editor.waitFor({ state: "hidden" });
    await button("New").click();
    await page.getByRole("menuitem", { name: "New deck" }).click();
    await page.getByLabel("Deck name", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const days = page.getByRole("slider", { name: "Study activity over the last seven days" });
    await days.focus();
    await days.press("ArrowLeft");
    assert.equal(await days.inputValue(), "5");
    const readout = page.locator(".day-readout");
    await readout.waitFor();
    assert.equal(await readout.textContent(), await days.getAttribute("aria-valuetext"));
    await days.press("End");
    assert.equal(await days.inputValue(), "6");
    await days.press("Escape");
    assert.ok(await readout.isHidden());
    const collection = button("Collection links");
    await collection.click();
    assert.ok(await button("Backups").isHidden());
    assert.ok(await button("Sync").isVisible());
    await collection.click();
    assert.ok(await button("Backups").isVisible());
    const session = page.getByRole("region", { name: "Next study session" });
    await session.getByRole("button", { name: "Start studying Geology" }).waitFor();
    await button("Browse cards in Geology").click();
    await button("Quartz").waitFor();
    await verifySidebarMaterial(page, ".inline-detail");
    const labelStarts = await page
      .locator(
        '.brand-name, .workspace-sidebar-heading [aria-keyshortcuts] > span, [data-destination] > span, #workspace-nav [aria-level="1"] > span.truncate',
      )
      .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().left));
    assert.ok(
      Math.max(...labelStarts) - Math.min(...labelStarts) < 1,
      "Profile, search, navigation and root sources share a text column",
    );
    assert.equal(await button("Moss").count(), 0);
    await button("Deck library").click();
    await days.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const cover = (name: string) => button(name).locator(".deck-cover").getAttribute("data-cover");
    const family = await cover("Natural history");
    assert.ok(family);
    assert.equal(await cover("Field guide"), family);

    const chart = page.getByRole("group", { name: "Chart series" });
    const position = await chart.boundingBox();
    await button("Activity").click();
    await button("By deck").click();
    const after = await chart.boundingBox();
    assert.ok(
      position &&
        after &&
        Math.abs(position.x - after.x) <= 1 &&
        Math.abs(position.y - after.y) <= 1,
      "Keep the chart controls in place when changing views",
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(
      await page
        .locator(".study-days li")
        .first()
        .evaluate((el) => getComputedStyle(el).transitionDuration),
      "0s",
    );
    await button("Forecast").click();
    // Selection geometry is published by ResizeObserver before paint.
    await chart.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    const indicator = await chart.evaluate((group) => {
      const active = group.querySelector<HTMLElement>('[aria-pressed="true"]')!;
      const track = getComputedStyle(group, "::before");
      return {
        duration: track.transitionDuration,
        offset: track.translate,
        width: track.width,
        target: [active.offsetLeft, active.offsetTop, active.offsetWidth],
      };
    });
    assert.equal(indicator.duration, "0s");
    assert.equal(indicator.offset, indicator.target[0] + "px " + indicator.target[1] + "px");
    assert.equal(indicator.width, indicator.target[2] + "px");
    await page.emulateMedia({ reducedMotion: null, colorScheme: null });
    for (const width of [1360, 1000, 768, 390, 320]) {
      await window.evaluate((win, size) => win.setContentSize(size, 800), width);
      await page.waitForFunction((size) => innerWidth === size, width);
      await days.hover();
      await readout.waitFor();
      assert.ok(
        await readout.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const toolbar = document.querySelector(".workspace-path")!.getBoundingClientRect();
          return box.top >= toolbar.bottom && box.left >= 0 && box.right <= innerWidth;
        }),
        "Study activity clears the toolbar at " + width,
      );
      await page.mouse.move(0, 0);
      const bounds = await page.locator('.queue [data-slot="table-container"]').evaluate((el) => ({
        viewport: el.clientWidth,
        table: el.scrollWidth,
      }));
      assert.equal(bounds.table, bounds.viewport, "Study actions fit at " + width);
      assert.ok(
        await page
          .locator(".queue .deck-cover svg")
          .first()
          .evaluate(
            (art) =>
              art.clientWidth === art.parentElement!.clientWidth &&
              art.clientHeight === art.parentElement!.clientHeight,
          ),
        "Deck artwork fills the cover at " + width,
      );
      const inset = await page
        .getByRole("button", { name: "Study Geology", exact: true })
        .evaluate((button) => {
          const queue = button.closest(".queue")!.getBoundingClientRect();
          return queue.right - button.getBoundingClientRect().right;
        });
      assert.ok(inset >= 8, "Study action must clear the queue edge at " + width);
      assert.ok(
        await page.locator(".library-plan").evaluate((el) => el.scrollWidth <= el.clientWidth),
        "Library fits at " + width,
      );
    }
    await window.evaluate((win) => win.setContentSize(1360, 800));
    await page.waitForFunction(() => innerWidth === 1360);
    await page.keyboard.press("/");
    const search = page.getByRole("searchbox", { name: "Find deck" });
    assert.ok(await search.evaluate((el) => el === document.activeElement));
    await search.press("ArrowDown");
    await page.locator('.queue button[id^="deck-"]:focus').waitFor();
    await page.keyboard.press("ArrowUp");
    assert.ok(await search.evaluate((el) => el === document.activeElement));
    await search.fill("Natural history");
    await search.press("ArrowDown");
    const [keyboardReview] = await Promise.all([
      waitForReviewer(app),
      page.keyboard.press("Meta+Enter"),
    ]);
    await keyboardReview.getByRole("button", { name: "Show answer", exact: true }).waitFor();
    await keyboardReview.close();
    await search.fill("");
    await page.keyboard.press("Control+k");
    const finder = page.locator('[data-slot="command-input"]');
    await finder.fill("New deck");
    await finder.press("Enter");
    await page.getByLabel("Deck name", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const chosen = await verifyDeckCustomizer(page);
    const [review] = await Promise.all([
      waitForReviewer(app),
      page.locator(".queue").getByRole("button", { name: "Study Geology", exact: true }).click(),
    ]);
    await review.getByRole("heading", { name: "Geology", exact: true }).waitFor();
    await review.getByRole("button", { name: "Show answer", exact: true }).waitFor();
    await review.locator(".study-deck " + chosen).waitFor();
    const face = review.frameLocator('iframe[title="Study card"]').locator(".orbit-face");
    await face.waitFor();
    await button("Settings").click();
    for (const [mode, ink] of [
      ["Dark", "rgb(246, 245, 247)"],
      ["System", null],
      ["Light", "rgb(26, 26, 30)"],
    ] as const) {
      await button(mode).click();
      // The switch reflects the optimistic choice before Electron saves it.
      await page
        .locator('[aria-label="Appearance"]:not([aria-busy="true"]) button[aria-pressed="true"]')
        .filter({ hasText: mode })
        .waitFor();
      const actual = await app.evaluate(({ nativeTheme }) => ({
        mode: nativeTheme.themeSource,
        dark: nativeTheme.shouldUseDarkColors,
      }));
      assert.equal(actual.mode, mode.toLowerCase());
      const theme = actual.dark ? "dark" : "light";
      await appearance(theme);
      await verifyNativeAppearance(mode);
      await review.locator('html[data-theme="' + theme + '"]').waitFor();
      await verifySidebarMaterial(page);
      assert.equal(await review.locator("html[data-native-sidebar]").count(), 0);
      if (ink) assert.equal(await face.evaluate((el) => getComputedStyle(el).color), ink);
    }
    await review.close();
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page.getByRole("button", { name: "Moss", exact: true }).click();
    assert.equal(await page.getByRole("textbox", { name: "Filter browser sidebar" }).count(), 0);
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await verifyWindowFrame(page);
    await verifySidebarMaterial(page, ".inline-detail");
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await page.getByRole("treeitem", { name: "Geology", exact: true }).waitFor();
    console.log(
      "Study directly from a deck row, native titlebar alignment, sidebar containment and collapse/reopen verified.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
