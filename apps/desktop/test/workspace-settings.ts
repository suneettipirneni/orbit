import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { execFileSync } from "node:child_process";
import { python, root } from "@orbit/collection/test-engine";
import { verifyFullSync } from "./full-sync.ts";
import { verifyEmptyCleanup } from "./empty-cleanup.ts";
import { rendererCoverage } from "./renderer-coverage.ts";
import { verifyBackupSettings } from "./backup-settings.ts";
import { verifySyncSettings } from "./sync-settings.ts";
import { verifySyncSignIn } from "./sync-sign-in.ts";
import { chromium } from "playwright-core";
import { startWorkspaceEngine } from "@orbit/collection";
import { listen } from "@orbit/api";
import { mkdir, mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const directory = await mkdtemp(join(tmpdir(), "orbit-settings-"));
execFileSync(python, [join(root, "apps/desktop/test/fixtures/finder_packages.py"), directory]);
let forward: ((event: string) => void) | undefined;
const engine = startWorkspaceEngine(
  {
    databasePath: join(directory, "source.anki2"),
    profile: "Web workspace",
    create: false,
  },
  (event) => forward?.(event),
);
try {
  const server = await listen(engine.call, true);
  try {
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      // The desktop main process normally forwards these collection events over IPC.
      forward = (event) => {
        if (event === "promptChanged" || event === "syncActivity")
          void page.evaluate((name) => {
            window.dispatchEvent(new CustomEvent("orbit:" + name));
          }, event);
      };
      await using _coverage = await rendererCoverage(page);
      page.setDefaultTimeout(12000);
      await page.addInitScript(() => {
        Object.assign(window, {
          orbitAccount: {
            pause: async () => false,
            run: async ({ action }: { action: string }) =>
              action === "verify"
                ? {
                    origin: "https://example.org",
                    memoryOnly: true,
                    account: {
                      id: "abc123",
                      name: "Example",
                      email: "student@example.org",
                      keys: [],
                      collections: [],
                    },
                  }
                : action === "begin"
                  ? { code: "ABCD2345", origin: "https://example.org" }
                  : {},
          },
        });
      });
      const media = join(directory, "source.media");
      await mkdir(media, { recursive: true });
      const filename = "study-diagram.txt";
      await writeFile(join(media, filename), "Polygon reference");
      await page.goto(server.url);
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      try {
        await button("Add note").waitFor();
        if (!(await button("Backups").isVisible())) await button("Collection links").click();
        await button("Backups").click();
        await verifyBackupSettings(page, directory);
        await button("Sync").click();
        await verifySyncSettings(page, directory);
        await verifySyncSignIn(page, directory);
        await button("Settings").click();
        await button("Account").click();
        const signIn = button("Sign in or create account");
        await signIn.click();
        await button("Cancel").click();
        await signIn.click();
        await button("Continue in browser").click();
        await page.getByText(/student@example.org/).waitFor();
        await button("Sign out").click();
        await page.getByRole("dialog").getByRole("button", { name: "Sign out" }).click();
        await signIn.waitFor();
        await button("Collection media").click();
        await verifyMediaRecovery(page, media, filename);
        await verifyEmptyCleanup(page, directory);
        await button("Run checks").click();
        await page.getByRole("button", { name: /^Media files/ }).click();
        await page.getByRole("checkbox", { name: filename }).waitFor();
        await button("Sync").click();
        await verifyFullSync(page, directory);
      } catch (e) {
        console.log((await page.locator("body").innerText()).slice(-580));
        throw e;
      }
    } finally {
      forward = undefined;
      await browser.close();
    }
  } finally {
    server.close();
  }
} finally {
  engine.close();
  await engine.closed;
  await rm(directory, { recursive: true, force: true });
}

async function verifyMediaRecovery(page: Page, media: string, filename: string) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const file = page.getByText(filename, { exact: true }).first();
  await file.waitFor();
  const search = page.getByPlaceholder("Search media…");
  await search.fill("absent");
  await page.getByText("No files match these filters.").waitFor();
  await button("Clear filters").click();
  await file.click();
  await page.getByText("Used in notes").waitFor();
  await page.keyboard.press("Escape");
  await button("Check media").click();
  await page.getByRole("checkbox", { name: filename }).click();
  await button("Trash selected (1)…").click();
  await button("Move to trash").click();
  await button("Restore media trash").click();
  await page.getByRole("checkbox", { name: filename }).waitFor();
  assert.equal(await readFile(join(media, filename), "utf8"), "Polygon reference");
  await button("Collection media").click();
}
