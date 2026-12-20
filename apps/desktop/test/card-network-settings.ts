import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";

const directory = await mkdtemp(join(tmpdir(), "orbit-network-settings-"));
try {
  openCollection(join(directory, "User 1", "collection.anki2"), { create: true }).close();
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Collection", exact: true })
      .click();
    const open = page.getByRole("button", { name: "Manage domains", exact: true });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Card network access", exact: true });
    const input = dialog.getByRole("textbox", { name: "Approved domains", exact: true });
    assert.equal(await input.inputValue(), "");
    await input.fill("*.example.com");
    await dialog.getByRole("button", { name: "Save domains", exact: true }).click();
    await dialog.getByText("Use exact domain names", { exact: false }).waitFor();
    await input.fill("API.EXAMPLE.COM");
    await dialog.getByRole("button", { name: "Save domains", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await open.click();
    assert.equal(await input.inputValue(), "api.example.com");
    await input.fill("");
    await dialog.getByRole("button", { name: "Save domains", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(
      JSON.parse(await readFile(join(directory, "User 1", "orbit-card-network.json"), "utf8")),
      { domains: [] },
    );
    console.log(
      "Packaged domain approvals: offline default, validation, save, reopen, revoke passed.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
