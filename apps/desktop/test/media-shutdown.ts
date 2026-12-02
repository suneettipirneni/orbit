import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright-core";
import { localSyncServer } from "./local-sync-server.ts";
import { mediaServerGate } from "./media-server-gate.ts";

export async function verifyMediaShutdown(
  first: Page,
  directory: string,
  profile: string,
  restart: () => Promise<Page>,
  exited: () => Promise<boolean>,
  endHost: (force: boolean) => void,
) {
  const fixture = join(directory, "media-quit");
  await mkdir(fixture);
  const server = await localSyncServer(fixture);
  const gate = await mediaServerGate(server.endpoint);
  const media = join(profile, "User 1", "collection.media");
  const remote = join(fixture, "server", "orbit", "media");
  let page = first;
  try {
    await server.withServer(async () => {
      await page.getByRole("button", { name: "Configure" }).click();
      const settings = page.getByRole("dialog", { name: "Sync settings" });
      await settings.getByLabel("Custom server URL").fill(gate.endpoint);
      await settings.getByRole("switch", { name: "Sync media files" }).check();
      await settings.getByRole("button", { name: "Save and sign out" }).click();
      await page.getByRole("button", { name: "Sign in to sync" }).click();
      const sign = page.getByRole("dialog", { name: "Sign in to sync" });
      await sign.getByLabel("Username").fill("orbit");
      await sign.getByLabel("Password").fill(server.password);
      await sign.getByRole("button", { name: "Sign in and sync" }).click();
      await page
        .getByRole("dialog", { name: "Upload this collection?" })
        .getByRole("button", { name: "Replace server copy" })
        .click();
      for (const action of ["finish", "stop", "host loss"] as const) {
        if (action !== "finish") {
          page = await restart();
          await page.getByRole("button", { name: "Sync", exact: true }).click();
        }
        const sync = page.getByRole("button", { name: "Sync now" });
        await sync.waitFor();
        // Full collection sync can finish before its background media transfer.
        // Do not block that initial transfer before settings become available.
        await page.getByRole("button", { name: "Configure" }).click({ trial: true });
        const file = "media-" + action + ".txt";
        await writeFile(join(media, file), action);
        gate.block();
        if (action === "finish") {
          await page.getByRole("button", { name: "Configure" }).click();
          const settings = page.getByRole("dialog", { name: "Sync settings" });
          await settings.getByRole("switch", { name: "Sync on profile open and close" }).check();
          await settings.getByRole("button", { name: "Save changes" }).click();
          await settings.waitFor({ state: "hidden" });
          // Ask macOS to quit the exact disposable process. This transfer begins on quit.
          endHost(false);
        } else {
          if (action === "stop") {
            await page.getByRole("button", { name: "Configure" }).click();
            const settings = page.getByRole("dialog", { name: "Sync settings" });
            await settings
              .getByRole("switch", { name: "Sync on profile open and close" })
              .uncheck();
            await settings.getByRole("button", { name: "Save changes" }).click();
          }
          await sync.click();
          for (let i = 0; !gate.held() && i < 150; i++) await delay(100);
          assert.ok(gate.held(), "Expected a media request");
          await page.evaluate(() => setTimeout(() => window.close(), 0));
        }
        const waiting = page.getByRole("dialog", { name: "Syncing media before quitting" });
        await waiting.waitFor({ timeout: 6000 });
        if (action === "finish") {
          await page.screenshot({
            path: join(directory, "media-shutdown.png"),
            scale: "css",
            animations: "disabled",
          });
          gate.release();
        } else if (action === "stop") {
          await page.setViewportSize({ width: 320, height: 410 });
          await waiting.getByRole("columnheader", { name: "Received" }).waitFor();
          assert.ok(
            await waiting
              .locator('[data-slot="table-container"]')
              .evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
            "Sent and received counts must fit at 320px",
          );
          await page.screenshot({
            path: join(directory, "media-shutdown-compact.png"),
            scale: "css",
            animations: "disabled",
          });
          await waiting.getByRole("button", { name: "Stop sync and quit" }).click();
        } else {
          endHost(true);
        }
        assert.ok(await exited(), "The app, service, and helpers should exit after " + action);
        if (action === "finish") assert.equal(await readFile(join(remote, file), "utf8"), action);
        else {
          assert.equal(await readFile(join(media, file), "utf8"), action);
          assert.equal(await readFile(join(remote, file), "utf8").catch(() => null), null);
        }
        gate.release();
      }
      page = await restart();
      await page.getByRole("button", { name: "Sync", exact: true }).click();
      await page.getByRole("button", { name: "Sync now" }).click();
      for (const action of ["stop", "host loss"]) {
        const file = join(remote, "media-" + action + ".txt");
        for (let i = 0; i < 150; i++) {
          if ((await readFile(file, "utf8").catch(() => null)) === action) break;
          await delay(100);
        }
        assert.equal(await readFile(file, "utf8"), action);
      }
      await page.evaluate(() => setTimeout(() => window.close(), 0));
      assert.ok(await exited());
    });
  } finally {
    gate.close();
  }
}
