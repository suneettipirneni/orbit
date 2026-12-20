import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { verifyQuitGuard } from "./verify-quit-guard.ts";

const directory = await mkdtemp(join(tmpdir(), "orbit-profile-switch-"));
const options = {
  ...desktopLaunch,
  env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
};
try {
  for (const name of ["User 1", "Languages"]) {
    const collection = await openAnkiCollection(join(directory, name, "collection.anki2"), {
      create: true,
    });
    await collection.close();
  }
  const app = await _electron.launch(options);
  const child = app.process();
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await page.getByRole("button", { name: "Deck library", exact: true }).waitFor();
    // Capture relaunch scheduling; the test owns the next launch so it can clean it up.
    await app.evaluate(({ app }, directory) => {
      app.relaunch = () => {
        const fs = process.getBuiltinModule("fs");
        fs.writeFileSync(
          directory + "/relaunch.json",
          fs.readFileSync(directory + "/.electron/active-profile.json"),
        );
      };
    }, directory);
    const window = await app.browserWindow(page);
    await window.evaluate((win) => win.webContents.send("orbit:event", "fields"));
    const fields = page.getByRole("dialog", { name: "Manage fields for note type", exact: true });
    const font = fields.getByRole("combobox", { name: "Font family", exact: true });
    await font.fill("Draft font");
    await font.press("Tab");
    await verifyQuitGuard(page, app, "Note fields");
    assert.equal(await font.inputValue(), "Draft font");
    await fields.getByRole("button", { name: "Save", exact: true }).click();
    await fields.waitFor({ state: "hidden" });
    await window.evaluate((win) => win.webContents.send("orbit:event", "addNote"));
    const editor = page.getByRole("dialog", { name: "Add note", exact: true, includeHidden: true });
    const field = editor.locator('[contenteditable="true"]').first();
    await field.fill("Preserve this unsaved note");
    await app.evaluate(({ app }) => app.quit());
    const confirmation = page.getByRole("dialog", {
      name: "Discard unsaved changes?",
      exact: true,
    });
    await confirmation.waitFor();
    await page.screenshot({ path: join(tmpdir(), "orbit-unsaved-quit.png"), scale: "css" });
    await confirmation.getByRole("button", { name: "Keep editing", exact: true }).click();
    assert.equal(await field.innerText(), "Preserve this unsaved note");
    await window.evaluate((win) => win.webContents.send("orbit:event", "profiles"));
    const dialog = page.getByRole("dialog", { name: "Profiles", exact: true });
    await dialog.getByText("Current profile", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Open", exact: true }).click();
    await confirmation.getByRole("button", { name: "Keep editing", exact: true }).click();
    assert.equal(await field.innerText(), "Preserve this unsaved note");
    assert.equal(child.exitCode, null);
    await assert.rejects(readFile(join(directory, "relaunch.json")), /ENOENT/);
    const exited = once(child, "exit", { signal: AbortSignal.timeout(20000) });
    await dialog.getByRole("button", { name: "Open", exact: true }).click();
    await confirmation.getByRole("button", { name: "Discard and continue", exact: true }).click();
    const [code] = await exited;
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(await readFile(join(directory, "relaunch.json"), "utf8")), {
      name: "Languages",
    });
  } catch (error) {
    console.error(error);
    throw error;
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      // A failing assertion may leave an intentional discard confirmation open.
      const fallback = setTimeout(() => child.kill("SIGKILL"), 5000);
      try {
        await app.evaluate(({ app }) => app.exit(1));
      } catch {
        /* Already exited. */
      } finally {
        clearTimeout(fallback);
      }
    }
  }
  const next = await _electron.launch(options);
  const nextProcess = next.process();
  try {
    const page = await next.firstWindow();
    await using _coverage = await rendererCoverage(page);
    await page.getByRole("button", { name: "Deck library", exact: true }).waitFor();
    const window = await next.browserWindow(page);
    await window.evaluate((win) => win.webContents.send("orbit:event", "profiles"));
    const row = page
      .getByRole("dialog", { name: "Profiles", exact: true })
      .getByText("Languages", { exact: true })
      .locator("../..");
    await row.getByText("Current profile", { exact: true }).waitFor();
    const previous = await openAnkiCollection(join(directory, "User 1", "collection.anki2"));
    await previous.close();
    await page.route("**/*", (route) =>
      route.request().resourceType() === "script" ? route.abort() : route.continue(),
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    const exited = once(nextProcess, "exit", { signal: AbortSignal.timeout(20000) });
    await next.evaluate(({ app }) => app.quit());
    assert.equal((await exited)[0], 0, "quit works when the React guard has not mounted");
    console.log(
      "Native quit and profile-switch cancellation preserved the draft; retry and explicit discard exited cleanly, persisted before relaunch, opened the selected profile and released the previous collection.",
    );
  } finally {
    if (nextProcess.exitCode === null && nextProcess.signalCode === null) await next.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
