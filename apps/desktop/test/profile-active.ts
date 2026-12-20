import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";

const directory = await mkdtemp(join(tmpdir(), "orbit-active-profile-"));
const options = {
  ...desktopLaunch,
  env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
};
try {
  for (const name of ["User 1", "Other"]) {
    const collection = await openAnkiCollection(join(directory, name, "collection.anki2"), {
      create: true,
    });
    await collection.close();
  }
  await mkdir(join(directory, "User 1", "collection.media"), { recursive: true });
  await writeFile(join(directory, "User 1", "collection.media", "preserved.txt"), "profile media");
  await writeFile(join(directory, "User 1", "profile-test.json"), '{"preserved":true}');
  for (const action of ["rename", "remove", "verify"] as const) {
    const app = await _electron.launch(options);
    const processHandle = app.process();
    try {
      const page = await app.firstWindow();
      await using _coverage = await rendererCoverage(page);
      page.setDefaultTimeout(10000);
      await page.getByRole("button", { name: "Deck library", exact: true }).waitFor();
      await app.evaluate(({ app, shell }, directory) => {
        app.relaunch = () => {};
        const fs = process.getBuiltinModule("fs");
        shell.trashItem = (path) => fs.promises.rename(path, directory + "/.removed");
      }, directory);
      const window = await app.browserWindow(page);
      await window.evaluate((win) => win.webContents.send("orbit:event", "profiles"));
      const profiles = page.getByRole("dialog", { name: "Profiles", exact: true });
      const current = profiles.getByText("Current profile", { exact: true }).locator("../..");
      await current.waitFor();
      const expected = action === "rename" ? "User 1" : action === "remove" ? "Renamed" : "Other";
      await current.getByText(expected, { exact: true }).waitFor();
      if (action === "verify") {
        assert.ok(await current.getByRole("button", { name: "Remove", exact: true }).isDisabled());
        await app.close();
        continue;
      }
      await current
        .getByRole("button", { name: action === "rename" ? "Rename" : "Remove", exact: true })
        .click();
      if (action === "rename") {
        await page.getByRole("textbox", { name: "Profile name", exact: true }).fill("Renamed");
      } else {
        await page
          .getByRole("dialog", { name: "Remove profile", exact: true })
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        assert.equal(
          await readFile(join(directory, "Renamed", "profile-test.json"), "utf8"),
          '{"preserved":true}',
        );
        await current.getByRole("button", { name: "Remove", exact: true }).click();
      }
      const exited = once(processHandle, "exit", { signal: AbortSignal.timeout(20000) });
      await page
        .getByRole("button", {
          name: action === "rename" ? "Save name" : "Move to Trash",
          exact: true,
        })
        .click();
      assert.equal((await exited)[0], 0);
      const destination = action === "rename" ? "Renamed" : ".removed";
      assert.equal(
        await readFile(join(directory, destination, "collection.media", "preserved.txt"), "utf8"),
        "profile media",
      );
      assert.equal(
        await readFile(join(directory, destination, "profile-test.json"), "utf8"),
        '{"preserved":true}',
      );
      const collection = await openAnkiCollection(join(directory, destination, "collection.anki2"));
      await collection.close();
      assert.equal(
        JSON.parse(await readFile(join(directory, ".electron", "active-profile.json"), "utf8"))
          .name,
        action === "rename" ? "Renamed" : "Other",
      );
    } finally {
      if (processHandle.exitCode === null && processHandle.signalCode === null) {
        const fallback = setTimeout(() => processHandle.kill("SIGKILL"), 5000);
        try {
          await app.evaluate(({ app }) => app.exit(1));
        } catch {
          /* Already closed. */
        } finally {
          clearTimeout(fallback);
        }
      }
    }
  }
  console.log(
    "Active profile rename and recoverable removal waited for clean shutdown, preserved collection/media/settings, honored cancellation and reopened the selected profile.",
  );
} finally {
  await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
