import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { verifyPreviewReplay, verifyPreviewClose } from "./preview-shortcuts.ts";
import { verifyCheckedPreview } from "./preview-navigation.ts";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type Request } from "playwright-core";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";

const profile = await mkdtemp(join(tmpdir(), "orbit-note-preview-"));
try {
  await mkdir(join(profile, "User 1"));
  const ids = seedSidebar(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Card browser").click();
    await button("Notes").click();
    await button("Sort by sort field").click();
    const header = page.locator('thead th[data-column="noteFld"]');
    if ((await header.getAttribute("aria-sort")) !== "descending")
      await button("Sort by sort field").click();
    await page.waitForFunction(() =>
      document
        .querySelector('tbody tr[data-browser-row] [data-column="noteFld"]')
        ?.textContent?.includes("Shale"),
    );
    const rows = page.locator("tbody tr[data-browser-row]");
    assert.deepEqual(
      await rows.evaluateAll((nodes) =>
        nodes.map((n) => Number(n.getAttribute("data-browser-row"))),
      ),
      [ids.shale, ids.quartz, ids.moss, ids.fern],
    );
    await page
      .locator(`[data-browser-row="${ids.quartz}"]`)
      .getByRole("button", { name: "Quartz", exact: true })
      .click();
    const inspected = app.waitForEvent("window");
    await button("Preview").click();
    const inspectorPreview = await inspected;
    try {
      const face = inspectorPreview.frameLocator('iframe[title="Card content"]');
      const nav = inspectorPreview.getByRole("navigation", { name: "Preview cards" });
      await face.getByText("Quartz", { exact: true }).waitFor();
      await nav.getByText("2 of 4", { exact: true }).waitFor();
      await verifyPreviewReplay(inspectorPreview);
      await nav.getByRole("button", { name: "Next card" }).click();
      await face.getByText("Moss", { exact: true }).waitFor();
      await nav.getByText("3 of 4", { exact: true }).waitFor();
      await page.locator(`[data-browser-row="${ids.moss}"][data-inspected]`).waitFor();
      assert.equal(
        await (await app.browserWindow(page)).evaluate((window) => window.isFocused()),
        false,
      );
      await nav.getByRole("button", { name: "Previous card" }).click();
      await face.getByText("Quartz", { exact: true }).waitFor();
      await page.bringToFront();
      await page
        .locator(`[data-browser-row="${ids.fern}"]`)
        .getByRole("button", { name: "Fern", exact: true })
        .click();
      await face.getByText("Fern", { exact: true }).waitFor();
      await nav.getByText("4 of 4", { exact: true }).waitFor();
      assert.equal(app.windows().length, 2, "focus changes reuse the existing preview");
      const previewWindow = await app.browserWindow(inspectorPreview);
      assert.equal(
        await previewWindow.evaluate((window) => window.isFocused()),
        false,
        "following does not steal browser focus",
      );
      await face.locator("body").click();
      await inspectorPreview.keyboard.press("b");
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      assert.ok(await inspectorPreview.getByRole("button", { name: "Show front" }).isDisabled());
      if (process.env.ORBIT_PREVIEW_SCREENSHOT)
        await inspectorPreview.screenshot({
          path: process.env.ORBIT_PREVIEW_SCREENSHOT,
          animations: "disabled",
        });
      await nav.getByRole("button", { name: "Previous card" }).click();
      await nav.getByText("3 of 4", { exact: true }).waitFor();
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      await verifyPreviewClose(app, inspectorPreview, "frame");
    } finally {
      if (!inspectorPreview.isClosed()) await inspectorPreview.close();
    }
    const reads: string[] = [];
    const record = (request: Request) => {
      if (request.url().endsWith("/api")) reads.push(request.postDataJSON().command);
    };
    page.on("request", record);
    await page
      .locator(`[data-browser-row="${ids.shale}"]`)
      .getByRole("button", { name: "Shale", exact: true })
      .click();
    await page.locator(".inline-detail .detail-title").filter({ hasText: "Shale" }).waitFor();
    await page
      .frameLocator('.inline-detail iframe[title="Card preview"]')
      .getByText("Shale", { exact: true })
      .waitFor();
    page.off("request", record);
    assert.equal(reads.filter((command) => command === "noteDetails").length, 1);
    assert.ok(!reads.includes("previewCard"), "closed preview should not receive follow requests");
    assert.equal(app.windows().length, 1, "changing rows cannot reopen a closed preview");
    // Click order and creation order both differ from the displayed descending order.
    for (const id of [ids.fern, ids.quartz])
      await page.locator(`[data-browser-row="${id}"]`).getByRole("checkbox").click();
    const opened = app.waitForEvent("window");
    await page
      .getByRole("group", { name: "Selected note actions" })
      .getByRole("button", { name: "Preview", exact: true })
      .click();
    const viewer = await opened;
    try {
      const face = viewer.frameLocator('iframe[title="Card content"]');
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      const backOnly = viewer.getByRole("checkbox", { name: "Back side only" });
      assert.equal(await backOnly.getAttribute("aria-checked"), "true");
      await viewer.locator("h1").click();
      await viewer.keyboard.press("b");
      await face.getByText("Quartz", { exact: true }).waitFor();
      const nav = viewer.getByRole("navigation", { name: "Preview cards" });
      await nav.getByText("1 of 2", { exact: true }).waitFor();
      assert.ok(await nav.getByRole("button", { name: "Previous card" }).isDisabled());
      await face.locator("body").click();
      await viewer.keyboard.press("ArrowRight");
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      await nav.getByText("1 of 2", { exact: true }).waitFor();
      await viewer.keyboard.press("ArrowLeft");
      await viewer.getByRole("button", { name: "Show back" }).waitFor();
      await face.getByText("Quartz", { exact: true }).waitFor();
      await viewer.locator("h1").click();
      await viewer.keyboard.press("ArrowRight");
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      await viewer.keyboard.press("ArrowRight");
      await face.getByText("Fern", { exact: true }).waitFor();
      await nav.getByText("2 of 2", { exact: true }).waitFor();
      await page.locator(`[data-browser-row="${ids.fern}"][data-inspected]`).waitFor();
      await viewer.keyboard.press("ArrowLeft");
      await face.getByText("Quartz", { exact: true }).waitFor();
      await face.locator("body").click();
      await viewer.keyboard.press("Enter");
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      await viewer.keyboard.press("Enter");
      await face.getByText("Fern", { exact: true }).waitFor();
      await nav.getByText("2 of 2", { exact: true }).waitFor();
      await viewer.locator("h1").click();
      await viewer.keyboard.press("Enter");
      await face.locator("#qa").filter({ hasText: "Observed" }).waitFor();
      await viewer.keyboard.press("Enter");
      await nav.getByText("2 of 2", { exact: true }).waitFor();
      await nav.getByRole("button", { name: "Previous card" }).click();
      await face.getByText("Quartz", { exact: true }).waitFor();
      await nav.getByRole("button", { name: "Next card" }).click();
      await face.getByText("Fern", { exact: true }).waitFor();
      await nav.getByText("2 of 2", { exact: true }).waitFor();
      assert.ok(await nav.getByRole("button", { name: "Next card" }).isDisabled());
      await nav.getByRole("button", { name: "Previous card" }).click();
      await face.getByText("Quartz", { exact: true }).waitFor();
      await verifyPreviewClose(app, viewer, "chrome");
    } finally {
      if (!viewer.isClosed()) await viewer.close();
    }
    await button("Clear selection").click();
    await button("Cards").click();
    await page.getByText("5 matching cards", { exact: true }).waitFor();
    await verifyCheckedPreview(page, app);
  } finally {
    await app.close();
  }
  console.log(
    "Packaged Notes preview preserves descending sort, checked-note order, and first siblings.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}
