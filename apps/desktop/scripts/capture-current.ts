import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type Page } from "playwright-core";
import { root } from "@orbit/collection";
import { seedSidebar } from "../../../packages/collection/test/fixtures/browser-sidebar.ts";

const output = process.env.ORBIT_SCREENSHOT_DIR ?? "/tmp/orbit-current-screens";
const profile = await mkdtemp(join(tmpdir(), "orbit-screens-"));
await mkdir(output, { recursive: true });
try {
  seedSidebar(join(profile, "User 1", "collection.anki2"));
  const app = await _electron.launch({
    colorScheme: null,
    executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(10000);
    await (await app.browserWindow(page)).evaluate((win) => win.setContentSize(1360, 860));
    async function capture(target: Page, name: string) {
      await target.evaluate(() => document.fonts.ready);
      await target.screenshot({
        path: join(output, name + ".png"),
        scale: "css",
        animations: "disabled",
      });
      console.log(name);
    }
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await page.getByRole("heading", { name: "Study queue", exact: true }).waitFor();
    await page.getByText("Loading study activity…", { exact: true }).waitFor({ state: "hidden" });
    await capture(page, "01-study-queue");
    const openedReview = app.waitForEvent("window");
    await page
      .locator(".queue")
      .getByRole("button", { name: "Study Natural history", exact: true })
      .click();
    const review = await openedReview;
    await review.getByRole("button", { name: "Show answer", exact: true }).waitFor();
    await review.frameLocator('iframe[title="Study card"]').locator("#qa").waitFor();
    await capture(review, "02-review");
    await review.getByRole("button", { name: "Show answer", exact: true }).click();
    await review
      .frameLocator('iframe[title="Study card"]')
      .getByText("Observed", { exact: true })
      .waitFor();
    await capture(review, "02b-review-answer");
    await review.close();
    await button("Card browser").click();
    await button("Moss").click();
    await button("Edit note").waitFor();
    await capture(page, "03-card-browser");
    await button("Notes").click();
    await page.getByRole("table", { name: "Notes", exact: true }).waitFor();
    await button("Moss").click();
    await page.locator(".linked-cards").waitFor();
    await capture(page, "03b-note-inspector");
    await page
      .locator('[data-slot="sidebar-content"]')
      .first()
      .evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
    await capture(page, "03c-sidebar-bottom");
    await page
      .locator('[data-slot="sidebar-content"]')
      .first()
      .evaluate((element) => {
        element.scrollTop = 0;
      });
    await button("Cards").click();
    await page.getByRole("grid", { name: "Cards", exact: true }).waitFor();
    await button("Moss").click();
    const openedPreview = app.waitForEvent("window");
    await button("Preview").click();
    const preview = await openedPreview;
    await preview
      .frameLocator('iframe[title="Card content"]')
      .getByText("Moss", { exact: true })
      .waitFor();
    await capture(preview, "04-preview");
    await preview.close();
    await button("Edit note").click();
    await page.getByRole("dialog").waitFor();
    await page.getByRole("dialog").locator('[contenteditable="true"]').first().waitFor();
    await page
      .frameLocator('iframe[title="Draft card content"]')
      .getByText("Moss", { exact: true })
      .waitFor();
    await capture(page, "05-editor");
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    await button("Settings").click();
    await page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Collection", exact: true })
      .waitFor();
    await page
      .getByRole("navigation", { name: "Preferences", exact: true })
      .getByRole("button", { name: "Collection", exact: true })
      .click();
    await page.getByRole("group", { name: "Study preferences", exact: true }).waitFor();
    await capture(page, "06-settings");
    for (const [route, heading, name] of [
      ["Note types", "Note types & templates", "07-note-types"],
      ["Collection media", "Collection media", "08-media"],
      ["Backups", "Restore points", "09-backups"],
      ["Collection tools", "Collection health", "10-collection-tools"],
    ]) {
      await button(route).click();
      await page.getByRole("heading", { name: heading, exact: true }).last().waitFor();
      await capture(page, name);
    }
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
