import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { verifyCardFocus, verifyCompactFocus, verifySourceFocus } from "./browser-focus.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";

const profile = await mkdtemp(join(tmpdir(), "orbit-browser-go-"));
try {
  const db = await openAnkiCollection(join(profile, "User 1", "collection.anki2"), {
    create: true,
  });
  try {
    const type = (await db.noteTypes()).find((t) => t.name === "Basic")!;
    for (let i = 1; i <= 123; i++)
      await db.addNote({
        deckId: 1,
        noteTypeId: type.id,
        fields: {
          Front:
            i === 1 ? '<span class="term">Atlas 001</span>' : "Atlas " + String(i).padStart(3, "0"),
          Back: String(i),
        },
      });
  } finally {
    await db.close();
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    const b = (name: string) => page.getByRole("button", { name, exact: true });
    const group = page.getByRole("group", { name: "Navigate results", exact: true });
    const inspected = page.locator(".browser-table tr[data-inspected] button[aria-pressed=true]");
    async function menu(key: string, enabled: boolean, click = false) {
      for (let i = 0; i < 45; i++) {
        if (
          await app.evaluate(
            ({ Menu }, { key, enabled, click }) => {
              const item = Menu.getApplicationMenu()?.getMenuItemById("browser-go-" + key);
              if (!item || item.enabled !== enabled) return false;
              if (click) item.click();
              return true;
            },
            { key, enabled, click },
          )
        )
          return;
        await delay(50);
      }
      assert.fail("Unexpected Go menu state for " + key + ", expected enabled=" + enabled);
    }
    async function position(n: number, total = 123) {
      await group.getByText("Result " + n + " of " + total, { exact: true }).waitFor();
    }
    await menu("search", false);
    await b("Card browser").click();
    await group.waitFor();
    await verifySourceFocus(page, menu);
    const rows = page.locator("tr[data-browser-row]");
    assert.ok((await rows.count()) > 10 && (await rows.count()) < 123);
    await rows.first().getByRole("checkbox").click();
    const pageSize = 11;
    const last = page.locator('tr[data-index="10"]').getByRole("button", { name: /Atlas/ }).first();
    await last.click();
    await position(pageSize);
    const search = page.getByRole("searchbox", { name: "Search cards" });
    await search.click();
    await search.fill("unsubmitted search");
    assert.equal(await search.inputValue(), "unsubmitted search");
    await verifyCardFocus(page, menu);
    await menu("next", true, true);
    await position(pageSize + 1);
    assert.equal(await search.inputValue(), "unsubmitted search");
    await inspected.press("Alt+ArrowUp");
    await position(pageSize);
    assert.equal(await rows.first().getByRole("checkbox").getAttribute("aria-checked"), "true");
    await inspected.press("Alt+Shift+ArrowDown");
    await position(123);
    await menu("next", false);
    await menu("last", false);
    await inspected.press("Alt+Shift+ArrowUp");
    await position(1);
    await menu("previous", false);
    await search.fill('"Front:Atlas 12*"');
    await search.press("Enter");
    await group.getByText("Result 1 of 4").waitFor();
    await menu("last", true, true);
    await position(4, 4);
    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "cards-navigation.png"),
        animations: "disabled",
      });
    }
    await b("Notes").click();
    await page.getByRole("searchbox", { name: "Search notes" }).waitFor();
    await group.getByText(/^Result \d of 4$/).waitFor();
    const win = await app.browserWindow(page);
    await win.evaluate((w) => w.setContentSize(390, 720));
    await page.waitForFunction(() => innerWidth === 390);
    if (!(await page.locator(".detail-drawer").isVisible()))
      await rows.first().getByRole("button", { name: /Atlas/ }).first().click();
    if (await group.getByRole("button", { name: "Last result" }).isEnabled())
      await menu("last", true, true);
    await position(4, 4);
    await menu("first", true, true);
    await position(1, 4);
    await group.getByRole("button", { name: "Next result" }).click();
    await position(2, 4);
    await group.getByRole("button", { name: "Next result" }).press("Alt+Shift+ArrowDown");
    await position(4, 4);
    const drawer = page.getByRole("dialog");

    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
      await drawer.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "notes-navigation-390.png"),
        animations: "disabled",
      });
    }
    const content = drawer.locator('[data-slot="drawer-content"]');
    assert.ok(await content.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await drawer.getByRole("button", { name: "Edit note" }).click();
    await page.getByRole("dialog", { name: "Edit note" }).waitFor();
    await menu("first", false);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Edit note" }).waitFor({ state: "hidden" });
    await verifyCompactFocus(page, menu);
  } finally {
    await app.close();
  }
  console.log(
    "Packaged browser navigated Cards and Notes across pages, retained draft text and checked rows, and scoped the Go menu to the active view.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
