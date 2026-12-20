import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { browserActionShortcuts } from "../../../packages/contracts/src/browser-shortcuts.ts";

const dir = await mkdtemp(join(tmpdir(), "orbit-action-keys-"));
try {
  await mkdir(join(dir, "User 1"));
  {
    using core = openCollection(join(dir, "User 1", "collection.anki2"), { create: true });
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    for (let i = 0; i < 3; i++) {
      const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = [`Specimen ${i}`, "Answer"];
      core.invoke("AddNote", { note, deckId: 1 });
    }
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: dir },
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await (await app.browserWindow(page)).evaluate((w) => w.setContentSize(1360, 850));
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page.getByRole("button", { name: "Specimen 0", exact: true }).click();
    for (const binding of browserActionShortcuts) {
      assert.equal(
        await app.evaluate(
          ({ Menu }, id) => Menu.getApplicationMenu()?.getMenuItemById(id)?.accelerator,
          binding.command,
        ),
        binding.accelerator,
      );
    }
    const press = (id: string) => {
      const binding = browserActionShortcuts.find((b) => b.command === id)!;
      return page.keyboard.press(
        [
          process.platform === "darwin" ? "Meta" : "Control",
          ...(binding.alt ? ["Alt"] : []),
          ...(binding.shift ? ["Shift"] : []),
          binding.key === "delete" ? "Delete" : binding.key,
        ].join("+"),
      );
    };
    await page.getByRole("checkbox", { name: "Select Specimen 1" }).click();
    await press("browser-card-info");
    await page.getByRole("link", { name: "Back to card browser" }).click();
    await page.locator("tr[data-inspected]").getByText("Specimen 1", { exact: true }).waitFor();
    await page.getByRole("checkbox", { name: "Select Specimen 2" }).click();
    const opened = app.waitForEvent("window");
    await press("browser-preview");
    const preview = await opened;
    await preview.getByText("1 of 2", { exact: true }).waitFor();
    await preview.close();
    await press("select-search-matches");
    await page.getByText("All 3 selected", { exact: true }).waitFor();
    await press("browser-toggle-mode");
    await page.getByRole("searchbox", { name: "Search notes", exact: true }).waitFor();
    await page.getByText("All 3 selected", { exact: true }).waitFor();
    await press("browser-toggle-mode");
    await page.getByRole("searchbox", { name: "Search cards", exact: true }).waitFor();
    await page.getByText("All 3 selected", { exact: true }).waitFor();
    await press("browser-invert-selection");
    await page
      .getByRole("button", { name: "Clear selection", exact: true })
      .waitFor({ state: "hidden" });
    await press("select-search-matches");
    await page.getByText("All 3 selected", { exact: true }).waitFor();
    for (const [id, title] of [
      ["open-batch-tags", "Edit tags"],
      ["open-change-note-type", "Change note type"],
      ["open-replace", "Find and replace"],
      ["open-delete-notes", "Delete notes"],
    ]) {
      await press(id);
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
      await page.getByRole("button", { name: "Close details", exact: true }).click();
    }
    await press("open-schedule");
    assert.equal(await page.locator("#open-schedule").getAttribute("aria-expanded"), "true");
    await page.getByRole("button", { name: "Close details", exact: true }).click();
    for (const [command, label] of [
      ["open-schedule-reposition", "Reposition new cards"],
      ["open-schedule-reset", "Reset to new"],
      ["open-schedule-grade", "Grade now"],
    ]) {
      await press(command);
      const action = page.getByRole("combobox", { name: "Action", exact: true });
      await action.waitFor();
      assert.equal((await action.innerText()).trim(), label);
      await page.getByRole("button", { name: "Close details", exact: true }).click();
    }
    await press("open-schedule");
    assert.equal(
      (await page.getByRole("combobox", { name: "Action", exact: true }).innerText()).trim(),
      "Set due date",
    );
    await page.getByRole("button", { name: "Close details", exact: true }).click();
    await press("open-remove-tags");
    await page.getByRole("textbox", { name: "Tags to remove", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close details", exact: true }).click();
    await press("open-batch-tags");
    await page.getByRole("textbox", { name: "Tags to add", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close details", exact: true }).click();
    await press("open-card-move");
    await page.getByRole("heading", { name: "Move to deck", exact: true }).waitFor();
    await page.getByRole("button", { name: "Close details", exact: true }).click();
    await press("export-selection");
    const exporter = page.getByRole("dialog").filter({ has: page.locator("#export-title") });
    await exporter.waitFor();
    await exporter.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.keyboard.press((process.platform === "darwin" ? "Meta" : "Control") + "+Shift+E");
    const existingEditor = page.getByRole("dialog", { name: "Edit note", exact: true });
    await existingEditor.waitFor();
    await existingEditor.getByRole("button", { name: "Cancel", exact: true }).click();
    await press("create-note-copy");
    const editor = page.getByRole("dialog", { name: "Create copy", exact: true });
    await editor.waitFor();
    await press("browser-toggle-mode");
    assert.equal(await page.locator("#card-search").getAttribute("aria-label"), "Search cards");
    await press("open-delete-notes");
    assert.equal(await page.getByRole("heading", { name: "Delete notes", exact: true }).count(), 0);
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await page.getByText("3 matching cards", { exact: true }).waitFor();
    console.log(
      "Browser action shortcuts passed native bindings, renderer actions and editor isolation.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
