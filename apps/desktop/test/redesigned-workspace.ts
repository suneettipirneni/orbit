import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { root } from "@orbit/collection";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";
import { verifyWindowFrame } from "./window-frame.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-redesign-workspace-"));
try {
  seedSidebar(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(7000);
    const window = await app.browserWindow(page);
    await window.evaluate((win) => win.setContentSize(1360, 800));
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    assert.equal(await page.locator(".inline-detail").count(), 0);
    await verifyWindowFrame(page);
    const [review] = await Promise.all([
      app.waitForEvent("window"),
      page.locator(".queue").getByRole("button", { name: "Study Geology", exact: true }).click(),
    ]);
    await review.getByRole("heading", { name: "Geology", exact: true }).waitFor();
    await review.getByRole("button", { name: "Show answer", exact: true }).waitFor();
    await review.close();
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    await page.getByRole("button", { name: "Moss", exact: true }).click();
    assert.equal(await page.getByRole("textbox", { name: "Filter browser sidebar" }).count(), 0);
    await page.getByRole("button", { name: "Collapse sidebar", exact: true }).click();
    await verifyWindowFrame(page);
    await page.getByRole("button", { name: "Expand sidebar", exact: true }).click();
    await page.getByRole("treeitem", { name: "Geology", exact: true }).waitFor();
    console.log(
      "Study directly from a deck row, native titlebar alignment, sidebar containment and collapse/reopen verified.",
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
