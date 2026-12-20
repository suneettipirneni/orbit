import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import {
  assertAlignedControls,
  assertInputFitsGroup,
  assertNoHorizontalOverflow,
} from "./control-geometry.ts";

const directory = await mkdtemp(join(tmpdir(), "orbit-packaged-controls-"));
try {
  const collection = await openAnkiCollection(join(directory, "User 1", "collection.anki2"), {
    create: true,
  });
  await collection.close();
  const core = openCollection(join(directory, "User 1", "collection.anki2"));
  const longName =
    "Core learning — language practice, medical terminology, and long-term professional development";
  try {
    const api = presetCommands(core);
    const preset = api.deckPresets({ deckId: 1 });
    api.saveDeckPreset({
      ticket: preset.ticket,
      presetId: preset.assigned,
      changes: {},
      rename: longName,
    });
  } finally {
    core.close();
  }
  const app = await _electron.launch({
    colorScheme: null,
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(7000);
    const window = await app.browserWindow(page);
    await window.evaluate((win) => win.setContentSize(1360, 800));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Create first note").click();
    await page.getByRole("dialog").locator('[contenteditable="true"]').first().waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await button("Backups").click();
    await page.getByRole("heading", { name: "No backups yet" }).waitFor();
    await button("Create backup").click();
    await page.locator(".backup-table").waitFor();
    await page.getByRole("searchbox", { name: "Search backups" }).fill("unmatched");
    await button("Clear search").click();
    await page.locator(".backup-table").waitFor();
    await button("Collection media").click();
    await page.getByRole("heading", { name: "No media files yet" }).waitFor();
    await window.evaluate((win) => win.setContentSize(320, 740));
    await page.waitForFunction(() => innerWidth === 320);
    await assertNoHorizontalOverflow(page.locator(".media-library"));
    const sample = join(directory, "Sample.txt");
    await writeFile(sample, "Sample observation");
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, sample);
    await button("Add file…").click();
    await page.getByRole("region", { name: "File preview" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await assertNoHorizontalOverflow(page.locator(".media-library"));
    await window.evaluate((win) => win.setContentSize(1360, 800));
    await page.waitForFunction(() => innerWidth === 1360);
    for (const [screen, toolbarClass, sortLabel] of [
      ["Collection media", ".media-toolbar", "Sort media"],
      ["Note types", ".type-toolbar", "Sort note types and templates"],
    ]) {
      await button(screen).click();
      const toolbar = page.locator(toolbarClass);
      const search = toolbar.locator('[data-slot="input-group"]');
      for (const control of [
        toolbar.getByRole("combobox", { name: sortLabel, exact: true }),
        toolbar.getByRole("button", { name: "Grid view", exact: true }),
        toolbar.getByRole("button", { name: "List view", exact: true }),
      ]) {
        await assertAlignedControls(search, control);
      }
      await toolbar.screenshot({ path: join(tmpdir(), "orbit-" + screen + "-toolbar.png") });
    }
    await button("Deck library").click();
    await button("Default").click();
    await button("Deck options").click();
    const dialog = page.getByRole("dialog", { name: "Deck options", exact: true });
    const preset = dialog.getByRole("combobox", { name: "Study preset", exact: true });
    await preset.waitFor();
    await page.evaluate(() => document.fonts.ready);
    const longValue = await preset.locator('[data-slot="select-value"]').evaluate((element) => ({
      width: element.clientWidth,
      scroll: element.scrollWidth,
      overflow: getComputedStyle(element).textOverflow,
    }));
    assert.ok(
      longValue.scroll > longValue.width,
      "Fixture must exercise selected-value truncation",
    );
    assert.equal(longValue.overflow, "ellipsis");
    await preset.click();
    const longChoice = page.getByRole("option", { name: longName, exact: true });
    await longChoice.waitFor();
    await assertNoHorizontalOverflow(longChoice);
    assert.ok(
      (await longChoice.boundingBox())!.height > 32,
      "Long option must wrap rather than lose its text",
    );
    await page.keyboard.press("Escape");
    for (const name of ["Timer", "Audio", "Siblings"]) {
      await dialog.getByRole("tab", { name, exact: true }).click();
      await assertNoHorizontalOverflow(
        dialog.locator('[data-slot="field-set"]').first().locator(".."),
      );
    }
    await dialog.getByRole("tab", { name: "Reviews", exact: true }).click();
    await assertAlignedControls(
      dialog.getByRole("textbox", { name: "Leech threshold", exact: true }),
      dialog.getByRole("combobox", { name: "Leech action", exact: true }),
    );
    await dialog.getByRole("tab", { name: "Order", exact: true }).click();
    const order = dialog.getByRole("combobox", { name: "Sort new cards by", exact: true });
    const value = order.locator('[data-slot="select-value"]');
    await order.click();
    const options = page.getByRole("option");
    await options.first().waitFor();
    for (const option of await options.all()) await assertNoHorizontalOverflow(option);
    const longOption = options.filter({ hasText: "Card type, then gathered order" });
    await longOption.click();
    const text = await value.evaluate((element) => ({
      overflow: getComputedStyle(element).textOverflow,
      width: element.clientWidth,
      scroll: element.scrollWidth,
    }));
    assert.equal(text.overflow, "ellipsis");
    assert.ok(text.width > 0);
    await order.press("Space");
    await options.first().waitFor();
    await page.keyboard.press("Escape");
    await options.first().waitFor({ state: "hidden" });
    assert.equal(await order.evaluate((element) => element === document.activeElement), true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });

    await button("Settings").click();
    const breadcrumb = await page
      .locator('[data-slot="breadcrumb-page"]:visible')
      .filter({ hasText: "Settings" })
      .evaluate((item) => {
        const active = getComputedStyle(item);
        const list = getComputedStyle(item.closest('[data-slot="breadcrumb-list"]')!);
        return {
          size: active.fontSize,
          line: active.lineHeight,
          weight: active.fontWeight,
          listSize: list.fontSize,
          listLine: list.lineHeight,
        };
      });
    assert.equal(breadcrumb.listSize, "13px");
    assert.equal(breadcrumb.size, "15px");
    assert.equal(breadcrumb.listLine, "20px");
    assert.equal(breadcrumb.line, "22px");
    assert.equal(breadcrumb.weight, "550");
    const workspace = page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Workspace", exact: true });
    const settings = page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Collection", exact: true });
    await workspace.focus();
    await workspace.press("Tab");
    const account = page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Account", exact: true });
    assert.equal(await account.evaluate((element) => element === document.activeElement), true);
    await account.press("Tab");
    assert.equal(await settings.evaluate((element) => element === document.activeElement), true);
    await settings.press("Enter");
    assert.equal(await settings.getAttribute("aria-current"), "page");
    await button("Backup retention settings").click();
    await assertInputFitsGroup(
      page.getByRole("spinbutton", { name: "Minimum time between backups", exact: true }),
    );
    await page.keyboard.press("Escape");
    await page
      .getByRole("group", { name: "Sync", exact: true })
      .getByRole("button", { name: "Configure", exact: true })
      .click();
    await page.getByRole("switch", { name: "Sync media files", exact: true }).uncheck();
    const interval = page.getByRole("spinbutton", { name: "Media sync interval", exact: true });
    assert.equal(await interval.isDisabled(), true);
    const opacity = await interval.evaluate((element) => ({
      input: getComputedStyle(element).opacity,
      group: getComputedStyle(element.closest('[data-slot="input-group"]')!).opacity,
    }));
    assert.equal(opacity.input, "1", "Disabled opacity belongs to the group, not both layers");
    assert.equal(opacity.group, "0.5");
    await assertInputFitsGroup(interval);
    console.log(
      "Packaged control alignment, switch overflow, select clipping/focus, settings navigation and disabled inputs verified.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
