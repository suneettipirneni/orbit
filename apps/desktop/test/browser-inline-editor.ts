import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { verifySidebarMaterial } from "./window-frame.ts";

const dir = await mkdtemp(join(tmpdir(), "orbit-inline-editor-"));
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
    const win = await app.browserWindow(page);
    await win.evaluate((w) => w.setContentSize(1500, 950));
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    async function layout(label: string) {
      await page.getByRole("combobox", { name: "Browser editor layout" }).click();
      await page.getByRole("option", { name: label, exact: true }).click();
    }
    await layout("Editor: automatic");
    await page.getByRole("button", { name: "Specimen 0", exact: true }).click();
    await page.getByRole("button", { name: "Edit note", exact: true }).click();
    const editor = page.getByRole("region", { name: "Note editor", exact: true });
    await editor.waitFor();
    await verifySidebarMaterial(page, ".browser-inline-editor");
    const field = editor.locator('[contenteditable="true"]').first();
    await field.fill("Changed specimen");
    const before = await editor.boundingBox();
    const grid = await page.locator(".browser-workspace").boundingBox();
    assert.ok(
      before && grid && before.x >= grid.x + grid.width - 1,
      "automatic editor is on the right",
    );
    await page.screenshot({ path: "/tmp/orbit-inline-editor-right.png" });
    assert.equal(await page.locator(".inline-detail").count(), 0, "editor replaces inspector");
    await page.getByRole("button", { name: "Specimen 1", exact: true }).click();
    await editor.getByText("Discard your changes?", { exact: true }).waitFor();
    await editor.getByRole("button", { name: "Keep editing", exact: true }).click();
    assert.equal(await field.innerText(), "Changed specimen", "row switch cannot replace draft");
    await layout("Editor: bottom");
    assert.equal(await field.innerText(), "Changed specimen", "layout switch retains draft");
    const bottom = await editor.boundingBox();
    const above = await page.locator(".browser-workspace").boundingBox();
    assert.ok(
      bottom && above && bottom.y >= above.y + above.height - 1,
      "bottom editor follows grid",
    );
    await page.screenshot({ path: "/tmp/orbit-inline-editor-bottom.png" });
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    await editor.getByText("Discard your changes?", { exact: true }).waitFor();
    await editor.getByRole("button", { name: "Keep editing", exact: true }).click();
    assert.equal(await field.innerText(), "Changed specimen");
    await editor.getByRole("button", { name: "Save changes", exact: true }).click();
    await editor.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Changed specimen", exact: true }).waitFor();
    await page.getByRole("combobox", { name: "Browser editor layout" }).waitFor();
    await page.getByRole("button", { name: "Changed specimen", exact: true }).click();
    await page.getByRole("button", { name: "Edit note", exact: true }).click();
    await field.fill("Discard me");
    await page.getByRole("button", { name: "Specimen 1", exact: true }).click();
    await editor.getByRole("button", { name: "Discard changes", exact: true }).click();
    await field.filter({ hasText: "Specimen 1" }).waitFor();
    await field.fill("Discard on navigation");
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    await editor.getByRole("button", { name: "Discard changes", exact: true }).click();
    await editor.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page.getByRole("button", { name: "Changed specimen", exact: true }).waitFor();
    await layout("Editor: dialog");
    await page.getByRole("button", { name: "Changed specimen", exact: true }).click();
    await page.getByRole("button", { name: "Edit note", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit note", exact: true });
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    console.log(
      "Inline editor passed right/bottom layout, draft preservation, guarded navigation, saving and dialog fallback.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(dir, { recursive: true, force: true });
}
