import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { verifyTransfer } from "./sync-transfer.ts";
import { localSyncServer } from "./local-sync-server.ts";

export async function verifyFullSync(page: Page, directory: string) {
  const server = await localSyncServer(directory);
  await server.withServer(async (whilePaused) => {
    const configure = page.getByRole("button", { name: "Configure" });
    const settings = page.getByRole("dialog", { name: "Sync settings" });
    const save = settings.getByRole("button", { name: "Save changes" });
    await configure.click();
    await settings.getByLabel("Custom server URL").fill(server.endpoint);
    await settings.getByRole("switch", { name: "Sync on profile open and close" }).uncheck();
    await save.click();
    await page
      .getByLabel("Sync account", { exact: true })
      .getByText("Sign in to 127.0.0.1 to sync notes, reviews, and media across devices.", {
        exact: true,
      })
      .waitFor();
    await page.getByRole("button", { name: "Sign in to sync" }).click();
    const signIn = page.getByRole("dialog", { name: "Sign in to sync" });
    await signIn.getByLabel("Username").fill("orbit");
    await signIn.getByLabel("Password").fill(server.password);
    await signIn.getByRole("button", { name: "Sign in and sync" }).click();
    const upload = page.getByRole("dialog", { name: "Upload this collection?" });
    await upload.waitFor();
    assert.equal(await upload.getByRole("button", { name: "Replace device copy" }).count(), 0);
    await page.screenshot({
      path: join(directory, "full-sync-upload.png"),
      scale: "css",
      animations: "disabled",
    });
    await page.keyboard.press("Escape");
    await upload.waitFor({ state: "hidden" });
    const sync = page.getByRole("button", { name: "Sync now" });
    await sync.click();
    await upload.waitFor();
    await whilePaused(async () => {
      await upload.getByRole("button", { name: "Replace server copy" }).click();
      await verifyTransfer(page, directory, "Uploading collection", false);
    });
    await upload.waitFor({ state: "hidden" });
    await page.getByRole("dialog", { name: "Uploading collection" }).waitFor({ state: "hidden" });
    await whilePaused(async () => {
      await sync.click();
      await verifyTransfer(page, directory, "Syncing collection", true);
    });
    await configure.click();
    await settings.getByRole("checkbox", { name: "Require a full sync" }).check();
    await save.click();
    await page.getByRole("button", { name: "Check status" }).click();
    await page.getByRole("status").filter({ hasText: "Full sync required" }).waitFor();
    await sync.click();
    const choice = page.getByRole("dialog", { name: "Choose a collection to keep" });
    const cancel = choice.getByRole("button", { name: "Cancel" });
    await choice.waitFor();
    await cancel
      .and(page.locator(":focus"))
      .waitFor({ state: "attached", timeout: 4000 })
      .catch(async (error) => {
        const active = await page.evaluate(() => ({
          focused: document.hasFocus(),
          element: document.activeElement?.outerHTML.slice(0, 300),
        }));
        throw new Error("Full sync initial focus: " + JSON.stringify(active), { cause: error });
      });
    assert.ok(await choice.getByRole("button", { name: "Continue" }).isDisabled());
    const keepLocal = choice.getByRole("radio", { name: "Keep this device’s copy" });
    await keepLocal.check();
    await page.screenshot({
      path: join(directory, "full-sync-choice.png"),
      scale: "css",
      animations: "disabled",
    });
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    await page.setViewportSize({ width: 320, height: 410 });
    await choice.getByRole("radio", { name: "Keep the server’s copy" }).check();
    const button = choice.getByRole("button", { name: "Replace device copy" });
    const footer = await choice.locator('[data-slot="dialog-footer"]').boundingBox();
    const detail = await choice.locator("#full-sync-detail-download").boundingBox();
    assert.ok(footer && detail && detail.y + detail.height <= footer.y);
    for (const action of [button, cancel]) {
      const box = await action.boundingBox();
      assert.ok(
        box && box.y >= 0 && box.y + box.height <= 410 && box.x >= 0 && box.x + box.width <= 320,
      );
    }
    await page.screenshot({
      path: join(directory, "full-sync-choice-compact.png"),
      scale: "css",
      animations: "disabled",
    });
    await whilePaused(async () => {
      await button.click();
      await verifyTransfer(page, directory, "Downloading collection", true);
    });
    await choice.waitFor({ state: "hidden" });
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Check status" }).click();
    await page.getByRole("status").filter({ hasText: "Full sync required" }).waitFor();
  });

  // Stop the same server the profile just used, then bring it back while
  // the error is open. Retry must use the existing account and collection.
  await page.getByRole("button", { name: "Sync now" }).click();
  const error = page.getByRole("dialog", { name: "Couldn’t reach the sync server" });
  await error.waitFor();
  await error.getByRole("button", { name: "Error details" }).click();
  await error.getByText(/A network error occurred/).waitFor();
  await page.screenshot({
    path: join(directory, "sync-error.png"),
    scale: "css",
    animations: "disabled",
  });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 320, height: 410 });
  const retry = error.getByRole("button", { name: "Retry sync" });
  const closeBox = await error.getByRole("button", { name: "Close" }).boundingBox();
  const retryBox = await retry.boundingBox();
  assert.ok(closeBox && retryBox && closeBox.x < retryBox.x && closeBox.y === retryBox.y);
  assert.ok(retryBox.x + retryBox.width <= 320 && retryBox.y + retryBox.height <= 410);
  assert.ok(await error.evaluate((element) => element.scrollHeight <= element.clientHeight + 1));
  assert.equal(await error.getByText(/for url \(\)/).count(), 0);
  await page.screenshot({
    path: join(directory, "sync-error-compact.png"),
    scale: "css",
    animations: "disabled",
  });
  await page.setViewportSize(viewport);
  await server.withServer(async () => {
    await retry.click();
    await error.waitFor({ state: "hidden" });
    const choice = page.getByRole("dialog", { name: "Choose a collection to keep" });
    await choice.getByRole("button", { name: "Cancel" }).click();
    await choice.waitFor({ state: "hidden" });
  });
}
