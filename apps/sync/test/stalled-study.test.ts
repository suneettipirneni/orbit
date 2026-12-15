import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { Browser, Page } from "playwright-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { waitForReviewer } from "../../desktop/test/wait-for-reviewer.ts";
import { studyFixture } from "./stalled-study.ts";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first();

async function rate(page: Page) {
  const frame = page.frameLocator('iframe[title="Study card"]');
  const face = (label: string) => frame.getByText(label, { exact: true }).waitFor();
  await face("Closest star to Earth?");
  await button(page, "Show answer").click();
  await face("The Sun");
  await button(page, "Easy").click();
  await face("Largest planet?");
}

// Browser and Electron use the same library. In Electron, the reviewer
// and summary are separate windows, and quitting tears down the utility
// process. Restart the entire owner in both cases, not just the renderer.
async function open(databasePath: string, desktop: boolean) {
  if (desktop) {
    const { _electron } = await import("playwright-core");
    const app = await _electron.launch({
      executablePath: process.env.ORBIT_TEST_ELECTRON,
      args: [fileURLToPath(new URL("../../desktop", import.meta.url))],
      env: { ...process.env, ORBIT_DATA_DIR: dirname(dirname(databasePath)) } as Record<
        string,
        string
      >,
      timeout: 15000,
    });
    const page = await app.firstWindow().catch(async (error) => {
      await app.close();
      throw error;
    });
    return {
      page,
      reviewer: () => waitForReviewer(app),
      end: async (review: Page) => {
        const opened = app.waitForEvent("window", { timeout: 8000 });
        await button(review, "End session").click();
        return opened;
      },
      close: () => app.close(),
    };
  }
  const { chromium } = await import("playwright-core");
  const engine = startWorkspaceEngine({ databasePath, profile: "Browser" });
  let api: Awaited<ReturnType<typeof listen>> | undefined;
  let browser: Browser | undefined;
  // Even a failed launch must release the database owner and the HTTP
  // listener. Otherwise the test can hang after reporting the error.
  async function close() {
    try {
      await browser?.close();
    } finally {
      engine.close();
      await engine.closed;
      await api?.close();
    }
  }
  try {
    api = await listen(engine.call, false);
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const page = await browser.newPage({ reducedMotion: "reduce" });
    await page.goto(api.url);
    return {
      page,
      reviewer: async () => page,
      end: async (review: Page) => {
        await button(review, "End session").click();
        return page;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

for (const desktop of [false, true])
  test(
    (desktop ? "Electron" : "Chrome") +
      " can browse, save, grade, undo and restart during a stuck exchange",
    {
      skip: desktop ? !process.env.ORBIT_TEST_ELECTRON : !process.env.ORBIT_SYNC_BROWSER,
      timeout: 80000,
    },
    async (t) => {
      const study = await studyFixture(t);
      const path = study.install();
      const first = await open(path, desktop);
      try {
        const { page } = first;
        page.setDefaultTimeout(8000);
        await page.locator("#deck-1").first().waitFor();
        await study.stalled();
        await button(page, "Card browser").click();
        await button(page, "Closest star to Earth?").waitFor();
        await button(page, "Deck library").click();
        await page.locator("#deck-1").first().click();
        await button(page, "Organize deck").click();
        await page.getByRole("textbox", { name: "Deck name" }).fill("Planets");
        await button(page, "Save changes").click();
        await button(page, "Save changes").waitFor({ state: "hidden" });
        await button(page, "Study deck").click();
        const reviewer = await first.reviewer();
        reviewer.setDefaultTimeout(8000);
        await rate(reviewer);
        const summary = await first.end(reviewer);
        await button(summary, "Undo last rating").click();
        await rate(await first.reviewer());
      } finally {
        await first.close();
      }
      study.restart();
      const restarted = await open(path, desktop);
      try {
        await restarted.page.locator("#deck-1").filter({ hasText: "Planets" }).first().waitFor();
        await study.reconnect();
        await restarted.page.locator("#deck-1").filter({ hasText: "From Mac" }).first().waitFor();
      } finally {
        await restarted.close();
      }
      study.verify();
    },
  );
