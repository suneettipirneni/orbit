import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";

const directory = await mkdtemp(join(tmpdir(), "orbit-profile-manager-"));
try {
  const initial = await openAnkiCollection(join(directory, "User 1", "collection.anki2"), {
    create: true,
  });
  await initial.close();
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  app.process().stderr?.on("data", (data) => process.stderr.write(data));
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await page.getByRole("button", { name: "Deck library", exact: true }).waitFor();
    const native = await app.browserWindow(page);
    await native.evaluate((win) => win.webContents.send("orbit:event", "profiles"));
    let dialog = page.getByRole("dialog", { name: "Profiles", exact: true });
    await dialog.getByText("Current profile", { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "New profile", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "New profile", exact: true });
    await dialog.getByRole("textbox", { name: "Profile name", exact: true }).fill("User 1");
    await dialog.getByRole("button", { name: "Create profile", exact: true }).click();
    await dialog.getByRole("alert").waitFor();
    await dialog.getByRole("textbox", { name: "Profile name", exact: true }).fill("Languages");
    await dialog.getByRole("button", { name: "Create profile", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Profiles", exact: true });
    await dialog
      .getByText("Languages", { exact: true })
      .waitFor()
      .catch(async (error) => {
        console.error(await page.locator("body").innerText());
        throw error;
      });
    await mkdir(join(directory, "Languages", "collection.media"), { recursive: true });
    await writeFile(join(directory, "Languages", "collection.media", "fixture.txt"), "preserved");
    await dialog
      .getByText("Languages", { exact: true })
      .locator("../..")
      .getByRole("button", { name: "Rename", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "Rename profile", exact: true });
    await dialog.getByRole("textbox", { name: "Profile name", exact: true }).fill("Japanese");
    await dialog.getByRole("button", { name: "Save name", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Profiles", exact: true });
    await dialog.getByText("Japanese", { exact: true }).waitFor();
    assert.equal(
      await readFile(join(directory, "Japanese", "collection.media", "fixture.txt"), "utf8"),
      "preserved",
    );
    const reopened = await openAnkiCollection(join(directory, "Japanese", "collection.anki2"));
    try {
      assert.ok((await reopened.noteTypes()).some((type) => type.name === "Basic"));
    } finally {
      await reopened.close();
    }
    await app.evaluate(async ({ shell }, directory) => {
      const { rename } = process.getBuiltinModule("fs").promises;
      shell.trashItem = (path) => rename(path, directory + "/.test-trash");
    }, directory);
    await dialog
      .getByText("Japanese", { exact: true })
      .locator("../..")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    dialog = page.getByRole("dialog", { name: "Remove profile", exact: true });
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Profiles", exact: true });
    await dialog
      .getByText("Japanese", { exact: true })
      .locator("../..")
      .getByRole("button", { name: "Remove", exact: true })
      .click();
    await page.getByRole("button", { name: "Move to Trash", exact: true }).click();
    await dialog.getByText("Current profile", { exact: true }).waitFor();
    assert.equal(await dialog.getByText("Japanese", { exact: true }).count(), 0);
    assert.equal(
      await readFile(join(directory, ".test-trash", "collection.media", "fixture.txt"), "utf8"),
      "preserved",
    );
    assert.ok(await dialog.getByRole("button", { name: "Remove", exact: true }).isDisabled());
    await dialog.screenshot({ path: join(tmpdir(), "orbit-profile-manager.png"), scale: "css" });
    console.log(
      "Packaged profile creation, duplicate rejection, rename preservation, removal cancel, recoverable trash handoff and active-profile guard passed.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
