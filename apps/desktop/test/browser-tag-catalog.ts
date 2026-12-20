import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openAnkiCollection, withAnkiMetadataRead } from "@orbit/anki-renderer/node";
import { _electron } from "playwright-core";
import { chooseOption } from "./choose-option.ts";

const directory = await mkdtemp(join(tmpdir(), "orbit-tag-manager-"));
const path = join(directory, "User 1", "collection.anki2");
try {
  const collection = await openAnkiCollection(path, { create: true });
  try {
    const nt = (await collection.noteTypes()).find((n) => n.name === "Basic")!;
    const note = await collection.addNote({
      deckId: 1,
      noteTypeId: nt.id,
      fields: { Front: "Maidenhair", Back: "Fern" },
      tags: ["field::fern", "old"],
    });
    await collection.updateNote(note.id, { tags: ["field::fern"] });
    await collection.addNote({
      deckId: 1,
      noteTypeId: nt.id,
      fields: { Front: "Sphagnum", Back: "Moss" },
      tags: ["field::moss"],
    });
  } finally {
    await collection.close();
  }
  const runtime = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await runtime.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(9000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog", { name: "Manage tags" });
    const picker = dialog.getByRole("combobox", { name: "Tag", exact: true });
    const action = (name: string) => dialog.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    const search = page.getByRole("searchbox", { name: "Search cards" });
    await search.fill("tag:field::fern");
    await search.press("Enter");
    await page.getByText("1 matching card", { exact: true }).waitFor();
    await button("Search options").click();
    await page.getByRole("menuitem", { name: "Manage tags…", exact: true }).click();
    await chooseOption(picker, { label: "field" });
    await dialog.getByRole("textbox", { name: "Full tag name" }).fill("science::plants");
    await action("Rename").click();
    await dialog.getByText("Renamed “field” on 2 notes.").waitFor();
    const screenshots = process.env.ORBIT_SCREENSHOT_DIR;
    if (screenshots) {
      await mkdir(screenshots, { recursive: true });
      await dialog.screenshot({
        path: join(screenshots, "manage-tags.png"),
        animations: "disabled",
      });
    }
    await action("Undo").click();
    await dialog.getByText("Tag change undone.").waitFor();
    await dialog.getByRole("tab", { name: "Organize" }).click();
    const branch = (path: string) => dialog.locator('[data-tag-path="' + path + '"]');
    await branch("field").dragTo(branch("old"));
    await dialog.getByText("Moved tags to “old” on 2 notes.").waitFor();
    await branch("old::field::fern").waitFor();
    await action("Undo").click();
    await branch("field::fern").waitFor();
    await page.setViewportSize({ width: 320, height: 620 });
    for (const tag of ["field::fern", "field::moss"]) {
      const check = dialog.getByRole("checkbox", { name: "Select " + tag, exact: true });
      await check.focus();
      await page.keyboard.press("Space");
    }
    await action("Move to…").press("Enter");
    assert.ok(await action("field::fern").isDisabled());
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (screenshots)
      await dialog.screenshot({
        path: join(screenshots, "tag-destination-320.png"),
        animations: "disabled",
      });
    await action("Top level").press("Enter");
    await dialog.getByText("Moved tags to the top level on 2 notes.").waitFor();
    await branch("fern").waitFor();
    await branch("moss").waitFor();
    await action("Undo").click();
    await branch("field::fern").waitFor();
    await page.setViewportSize({ width: 1280, height: 800 });
    await dialog.getByRole("tab", { name: "Edit", exact: true }).click();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await search.inputValue(), "tag:field::fern");
    await button("Notes").click();
    await runtime.evaluate(async ({ Menu }) => {
      const item = Menu.getApplicationMenu()?.getMenuItemById("manage-tags");
      const deadline = Date.now() + 5000;
      while (item && !item.enabled && Date.now() < deadline)
        await new Promise((resolve) => setTimeout(resolve, 25));
      if (!item?.enabled) throw Error("Manage Tags unavailable in Notes");
      item.click();
    });
    await page.setViewportSize({ width: 320, height: 620 });
    await chooseOption(picker, { label: "field::fern" });
    await action("Remove…").click();
    await action("Cancel").click();
    await action("Remove…").click();
    await action("Remove tag").click();
    await dialog.getByText("Removed “field::fern”. 1 note updated.").waitFor();
    await action("Undo").click();
    await dialog.getByText("Tag change undone.").waitFor();
    await action("Clear unused tags").click();
    await dialog.getByText("Cleared 1 unused tag.").waitFor();
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    if (screenshots)
      await page.screenshot({
        path: join(screenshots, "manage-tags-320.png"),
        animations: "disabled",
      });
    await action("Clear unused tags").click();
    await dialog.getByText("No unused tags.").waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  } finally {
    await runtime.close();
  }
  await withAnkiMetadataRead(path, directory, (db) => {
    assert.deepEqual(
      db
        .prepare("SELECT tags FROM notes ORDER BY id")
        .all()
        .map((row) => row.tags),
      [" field::fern ", " field::moss "],
    );
    assert.ok(
      !db
        .prepare("SELECT tag FROM tags NOT INDEXED")
        .all()
        .some((row) => row.tag === "old"),
    );
  });
  console.log(
    "Packaged tag manager passed branch rename and removal, Undo, unused-tag cleanup, both browser modes and 320 px layout.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
