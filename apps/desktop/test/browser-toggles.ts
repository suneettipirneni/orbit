import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { DatabaseSync } from "node:sqlite";
import { _electron } from "playwright-core";
import { seedBrowserToggles } from "../../../packages/collection/test/fixtures/browser-toggles.ts";
import { verifyBrowserHistorySequence } from "./browser-history-sequence.ts";
const profile = await mkdtemp(join(tmpdir(), "orbit-browser-toggle-"));
try {
  await mkdir(join(profile, "User 1"));
  const path = join(profile, "User 1", "collection.anki2");
  const [a, b, c, d, out] = seedBrowserToggles(path);
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile },
  });
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(8000);
    const window = await app.browserWindow(page);
    await window.evaluate((win) => win.setContentSize(1360, 800));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const row = (id: number) => page.locator(`tr[data-browser-row="${id}"]`);
    async function menu(id: string, enabled = true, click = false) {
      // SQLite commits before the renderer receives the mutation response.
      // Wait for both sides of the native-menu bridge before issuing the next action.
      if (enabled)
        await page.waitForFunction((id) => {
          const command = [
            ...document.querySelectorAll<HTMLButtonElement>("button[data-workspace-command]"),
          ].find((button) => (button.dataset.workspaceCommand || button.id) === id);
          return command && !command.disabled;
        }, id);
      for (let attempt = 0; attempt < 80; attempt++) {
        if (
          await app.evaluate(
            ({ Menu }, { id, enabled, click }) => {
              const item = Menu.getApplicationMenu()?.getMenuItemById(id);
              if (!item || item.enabled !== enabled) return false;
              if (click) item.click();
              return true;
            },
            { id, enabled, click },
          )
        )
          return;
        await delay(50);
      }
      assert.fail("Unexpected menu state: " + id);
    }
    async function values(field: "queue" | "flags", ids: number[], expected: number) {
      for (let attempt = 0; attempt < 80; attempt++) {
        if (
          ids.every(
            (id) =>
              Number(
                (
                  db.prepare(`select ${field} value from cards where id=?`).get(id) as {
                    value: number;
                  }
                ).value,
              ) === expected,
          )
        )
          return;
        await delay(50);
      }
      assert.fail(field + " did not become " + expected);
    }
    await menu("browser-toggle-suspend", false);
    await button("Card browser").click();
    await row(a.id).getByRole("button", { name: "Alpha", exact: true }).click();
    // Let the inspector finish opening before dispatching a native command.
    await button("Close details").waitFor();
    await menu("browser-toggle-flag-1", true, true);
    await values("flags", [a.id], 1);
    await values("flags", [b.id, out.id], 0);
    await menu("browser-toggle-flag-1", true, true);
    await values("flags", [a.id], 0);
    await row(a.id).getByRole("checkbox").click();
    await row(c.id).getByRole("checkbox").click();
    await menu("browser-toggle-suspend", true, true);
    await values("queue", [a.id, c.id], -1);
    assert.equal(await row(a.id).getByRole("checkbox").getAttribute("aria-checked"), "true");
    assert.equal(await row(c.id).getByRole("checkbox").getAttribute("aria-checked"), "true");
    await menu("browser-toggle-suspend", true, true);
    await values("queue", [a.id, c.id], 0);
    await button("Clear selection").click();
    await button("Notes").click();
    await row(a.noteId).getByRole("button", { name: "Alpha", exact: true }).click();
    await row(a.noteId).getByRole("checkbox").click();
    await row(c.noteId).getByRole("checkbox").click();
    for (let flag = 1; flag <= 7; flag++) {
      await menu("browser-toggle-flag-" + flag, true, true);
      await values("flags", [a.id, b.id, c.id, d.id], flag);
    }
    await menu("browser-toggle-flag-7", true, true);
    await values("flags", [a.id, b.id, c.id, d.id], 0);
    await menu("browser-toggle-bury", true, true);
    await values("queue", [a.id, b.id, c.id, d.id], -3);
    await menu("browser-toggle-bury", true, true);
    await values("queue", [a.id, b.id, c.id, d.id], 0);
    await values("queue", [out.id], 0);
    await values("flags", [out.id], 0);
    await menu("browser-toggle-suspend");
    await page.keyboard.press(process.platform === "darwin" ? "Meta+j" : "Control+j");
    await values("queue", [a.id, b.id, c.id, d.id], -1);
    await menu("browser-toggle-suspend", true, true);
    await values("queue", [a.id, b.id, c.id, d.id], 0);
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await menu("browser-toggle-bury");
    await page.keyboard.press(modifier + "+Shift+j");
    await values("queue", [a.id, b.id, c.id, d.id], -3);
    await menu("browser-toggle-bury");
    await page.keyboard.press(modifier + "+Shift+j");
    await values("queue", [a.id, b.id, c.id, d.id], 0);
    await menu("browser-toggle-flag-7");
    await page.keyboard.press(modifier + "+7");
    await values("flags", [a.id, b.id, c.id, d.id], 7);
    await menu("browser-toggle-flag-7");
    await page.keyboard.press(modifier + "+7");
    await values("flags", [a.id, b.id, c.id, d.id], 0);
    await menu("toggle-note-mark");
    await page.keyboard.press(modifier + "+k");
    for (let attempt = 0; attempt < 80; attempt++) {
      const notes = [a.noteId, c.noteId].map(
        (id) => (db.prepare("select tags from notes where id=?").get(id) as { tags: string }).tags,
      );
      if (notes.every((tags) => tags.includes("marked"))) break;
      if (attempt === 79) assert.fail("Mark shortcut did not update selected notes");
      await delay(50);
    }
    assert.equal(
      await page.getByRole("dialog").count(),
      0,
      "Mark shortcut must not open workspace search",
    );
    await verifyBrowserHistorySequence(app, db);
    await button("Edit note").click();
    await page.getByRole("dialog", { name: "Edit note", exact: true }).waitFor();
    await menu("browser-toggle-suspend", false);
    await page.keyboard.press("Escape");
    await menu("browser-toggle-suspend");
    const accelerators = await app.evaluate(({ Menu }) =>
      ["browser-toggle-suspend", "browser-toggle-bury", "browser-toggle-flag-7"].map(
        (id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.accelerator,
      ),
    );
    assert.deepEqual(accelerators, [
      "CommandOrControl+J",
      "CommandOrControl+Shift+J",
      "CommandOrControl+7",
    ]);
    console.log(
      "Native browser toggles verified: current-row fallback, retained selection, note siblings, repeated flags, suspension, burial, dialog isolation and accelerators.",
    );
  } finally {
    db.close();
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
