import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { verifySortPosition } from "./browser-sort-position.ts";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedPreviewPages } from "../../../packages/collection/test/fixtures/preview-pages.ts";
import { _electron } from "playwright-core";

const profile = await mkdtemp(join(tmpdir(), "orbit-preview-pages-"));
try {
  await mkdir(join(profile, "User 1"));
  seedPreviewPages(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await page.waitForLoadState();
    await page.evaluate(() => {
      for (const mode of ["cards", "notes"])
        localStorage.setItem(
          `orbit.browser.sort.${mode}`,
          JSON.stringify({ column: "noteFld", direction: "asc" }),
        );
    });
    await page.getByRole("button", { name: "Card browser", exact: true }).click();
    for (const mode of ["Cards", "Notes"]) {
      const switchMode = page.getByRole("button", { name: mode, exact: true });
      if (mode === "Notes") {
        // Keep the identity conversion in flight. The visible Cards result
        // must no longer accept commands intended for the incoming Notes.
        let release!: () => void;
        const hold = new Promise<void>((done) => {
          release = done;
        });
        await page.route("**/api", async (route) => {
          if (route.request().postDataJSON().command === "browserMatchIds") await hold;
          await route.continue();
        });
        try {
          await switchMode.click();
          await page.locator('[inert] .browser-table[aria-label="Cards"]').waitFor();
          const first = page.locator('[inert] button[aria-label="First result"]');
          assert.ok(await first.isDisabled());
          assert.equal(await first.getAttribute("data-workspace-events"), null);
        } finally {
          release();
          await page.unrouteAll({ behavior: "wait" });
        }
      } else await switchMode.click();
      await verifySortPosition(page, mode);
      await page.locator(".browser-table").evaluate((table) => {
        table.parentElement!.scrollTop = table.parentElement!.scrollHeight;
      });
      await page.getByRole("button", { name: "Specimen 49", exact: true }).click();
      await page
        .locator("tr[data-inspected]")
        .getByRole("button", { name: "Specimen 49", exact: true })
        .waitFor();
      const opened = app.waitForEvent("window");
      await page.getByRole("button", { name: "Preview", exact: true }).click();
      const preview = await opened;
      try {
        const nav = preview.getByRole("navigation", { name: "Preview cards" });
        const face = preview.frameLocator('iframe[title="Card content"]');
        await face
          .getByText("Specimen 49", { exact: true })
          .waitFor()
          .catch(async (error) => {
            console.log("Preview mismatch", mode, await face.locator("body").innerText());
            throw error;
          });
        const originalUrl = preview.url();
        await nav.getByRole("button", { name: "Next card" }).click();
        await face.getByText("Specimen 50", { exact: true }).waitFor();
        await page
          .locator("tr[data-inspected]")
          .getByRole("button", { name: "Specimen 50", exact: true })
          .waitFor();
        assert.ok((await page.locator("tbody tr[data-browser-row]").count()) < 50);
        assert.equal(preview.url(), originalUrl, "browser reflection must not reload the preview");
        await nav.getByText("51 of 55", { exact: true }).waitFor();
        await nav.getByRole("button", { name: "Previous card" }).click();
        await face.getByText("Specimen 49", { exact: true }).waitFor();
        await page
          .locator("tr[data-inspected]")
          .getByRole("button", { name: "Specimen 49", exact: true })
          .waitFor();
        assert.ok(
          (await page.locator("tbody tr[data-browser-row]").count()) < 50,
          "Only the visible window is mounted",
        );
        assert.equal(preview.url(), originalUrl);
      } finally {
        await preview.close();
      }
    }
  } finally {
    await app.close();
  }
  console.log("Preview updates Cards and Notes browser pages without reloading the preview.");
} finally {
  await rm(profile, { recursive: true, force: true });
}
