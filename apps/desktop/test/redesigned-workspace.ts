import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { root } from "@orbit/collection";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";
import { verifyWindowFrame } from "./window-frame.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-redesign-workspace-"));
try {
  seedSidebar(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    colorScheme: null,
    executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(7000);
    const window = await app.browserWindow(page);
    await window.evaluate((win) => win.setContentSize(1360, 800));
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    assert.equal(await page.locator(".inline-detail").count(), 0);
    await verifyWindowFrame(page);
    const appearance = (mode: string) => page.locator('html[data-theme="' + mode + '"]').waitFor();
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await appearance("dark");
    const collection = button("Collection links");
    await collection.click();
    assert.ok(await button("Backups").isHidden());
    assert.ok(await button("Sync").isVisible());
    await collection.click();
    assert.ok(await button("Backups").isVisible());
    const session = page.getByRole("region", { name: "Next study session" });
    await session.getByRole("button", { name: "Start studying Geology" }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [1360, 768, 390, 320]) {
      await window.evaluate((win, size) => win.setContentSize(size, 800), width);
      await page.waitForFunction((size) => innerWidth === size, width);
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
    await page.keyboard.press("Control+k");
    const finder = page.locator('[data-slot="command-input"]');
    await finder.fill("New deck");
    await finder.press("Enter");
    await page.getByLabel("Deck name", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const [review] = await Promise.all([
      app.waitForEvent("window"),
      page.locator(".queue").getByRole("button", { name: "Study Geology", exact: true }).click(),
    ]);
    await review.getByRole("heading", { name: "Geology", exact: true }).waitFor();
    await review.getByRole("button", { name: "Show answer", exact: true }).waitFor();
    const face = review.frameLocator('iframe[title="Study card"]').locator(".orbit-face");
    await face.waitFor();
    await button("Settings").click();
    for (const [mode, ink] of [
      ["Light", "rgb(23, 29, 39)"],
      ["System", null],
      ["Dark", "rgb(239, 240, 243)"],
    ] as const) {
      await button(mode).click();
      await page.locator('button[aria-pressed="true"]').filter({ hasText: mode }).waitFor();
      const actual = await app.evaluate(({ nativeTheme }) => ({
        mode: nativeTheme.themeSource,
        dark: nativeTheme.shouldUseDarkColors,
      }));
      assert.equal(actual.mode, mode.toLowerCase());
      const theme = actual.dark ? "dark" : "light";
      await appearance(theme);
      await review.locator('html[data-theme="' + theme + '"]').waitFor();
      if (ink) assert.equal(await face.evaluate((el) => getComputedStyle(el).color), ink);
    }
    await review.close();
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page.getByRole("button", { name: "Moss", exact: true }).click();
    assert.equal(await page.getByRole("textbox", { name: "Filter browser sidebar" }).count(), 0);
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await verifyWindowFrame(page);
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
