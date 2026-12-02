import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifySyncSettings(page: Page, directory: string) {
  const trigger = page.getByRole("button", { name: "Configure" });
  const dialog = page.getByRole("dialog", { name: "Sync settings" });
  await trigger.click();
  const timeout = dialog.getByRole("spinbutton", { name: "Network timeout" });
  const interval = dialog.getByRole("spinbutton", { name: "Media sync interval" });
  const media = dialog.getByRole("switch", { name: "Sync media files" });
  const save = dialog.getByRole("button", { name: "Save changes" });
  const original = await timeout.inputValue();
  await timeout.fill("72");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await trigger.and(page.locator(":focus")).waitFor({ state: "attached", timeout: 3000 });
  await trigger.click();
  assert.equal(await timeout.inputValue(), original);
  await timeout.fill("29");
  await save.click();
  await dialog
    .getByRole("alert")
    .getByText(/30 to 99,999/)
    .waitFor();
  await timeout.fill("72");
  await media.uncheck();
  assert.ok(await interval.isDisabled());
  await media.check();
  await interval.fill("20");
  await page.screenshot({
    path: join(directory, "sync-settings.png"),
    scale: "css",
    animations: "disabled",
  });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 320, height: 568 });
  const assertFooterVisible = async () => {
    const bounds = await dialog.boundingBox();
    assert.ok(bounds);
    for (const button of [save, dialog.getByRole("button", { name: "Cancel" })]) {
      const box = await button.boundingBox();
      assert.ok(box && box.x >= bounds.x && box.x + box.width <= bounds.x + bounds.width);
      assert.ok(box.y >= bounds.y && box.y + box.height < bounds.y + bounds.height);
    }
  };
  await assertFooterVisible();
  await page.screenshot({
    path: join(directory, "sync-settings-compact.png"),
    scale: "css",
    animations: "disabled",
  });
  await page.setViewportSize({ width: 320, height: 410 });
  await assertFooterVisible();
  await save.click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText("20 min", { exact: true }).waitFor();
  await page.setViewportSize(viewport);
  await trigger.click();
  assert.equal(await timeout.inputValue(), "72");
  await dialog.getByRole("button", { name: "Cancel" }).click();
}
