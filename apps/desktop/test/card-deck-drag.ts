import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { _electron } from "playwright-core";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-card-deck-drag-"));
try {
  await mkdir(join(profile, "User 1"));
  const path = join(profile, "User 1", "collection.anki2");
  const ids = seedSidebar(path);
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(8000);
    await (await app.browserWindow(page)).evaluate((win) => win.setContentSize(1360, 900));
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    const tree = page.getByRole("tree", { name: "Browser sources" });
    const target = tree.getByRole("treeitem", { name: "Geology", exact: true });
    await target.waitFor();
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const snapshot = () => db.prepare("select id,nid,did from cards order by id").all();
      const before = snapshot();
      await button("Cards").click();
      const grid = page.getByRole("grid", { name: "Cards" });
      await grid.getByRole("checkbox", { name: "Select Moss", exact: true }).check();
      await grid.getByRole("checkbox", { name: "Select Fern", exact: true }).check();
      await grid.getByRole("button", { name: "Moss", exact: true }).dragTo(target);
      await page.getByText("Moved 2 cards to Geology.", { exact: true }).waitFor();
      const moved = snapshot();
      const destination = before.find((row) => Number(row.nid) === ids.shale)!.did;
      for (const row of moved) {
        const changed = [ids.moss, ids.fern].includes(Number(row.nid));
        assert.equal(row.did, changed ? destination : before.find((old) => old.id === row.id)!.did);
      }
      assert.equal(await grid.locator('[role="checkbox"][aria-checked="true"]').count(), 2);
      await button("Undo").click();
      await page.getByText("Deck move undone.", { exact: true }).waitFor();
      assert.deepEqual(snapshot(), before);

      await button("Notes").click();
      const notes = page.getByRole("table", { name: "Notes" });
      const quartz = notes.getByRole("button", { name: "Quartz", exact: true });
      await quartz.waitFor();
      await quartz.dragTo(tree.getByRole("treeitem", { name: "Natural history", exact: true }));
      await page.getByText("Moved 2 cards to Natural history.", { exact: true }).waitFor();
      const siblings = snapshot().filter((row) => Number(row.nid) === ids.quartz);
      assert.equal(siblings.length, 2);
      assert.ok(siblings.every((row) => row.did !== destination));
      assert.equal(siblings[0].did, siblings[1].did);
      await button("Undo").click();
      await page.getByText("Deck move undone.", { exact: true }).waitFor();
      assert.deepEqual(snapshot(), before);
      // An external payload cannot move cards, even if it uses our MIME label.
      await target.evaluate((element) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData("application/x-orbit-card-selection", "[1]");
        element.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer }));
      });
      assert.deepEqual(snapshot(), before);
      console.log("Packaged card and note deck drops, selection retention and Undo passed.");
    } finally {
      db.close();
    }
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
