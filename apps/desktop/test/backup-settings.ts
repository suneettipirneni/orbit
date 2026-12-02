import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyBackupSettings(page: Page, directory: string) {
  const trigger = page.getByRole("button", { name: "Backup retention settings" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Backup settings" });
  const daily = dialog.getByRole("spinbutton", { name: "Daily", exact: true });
  const interval = dialog.getByRole("spinbutton", { name: "Minimum time between backups" });
  const original = await daily.inputValue();
  await daily.fill("87");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate((element) => document.activeElement === element));
  await trigger.click();
  assert.equal(await daily.inputValue(), original);
  await interval.fill("4");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog
    .getByRole("alert")
    .getByText(/Minimum time between backups/)
    .waitFor();
  assert.equal(await interval.getAttribute("aria-invalid"), "true");
  await interval.fill("45");
  await daily.fill("17");
  await page.screenshot({
    path: join(directory, "backup-settings.png"),
    scale: "css",
    animations: "disabled",
  });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 320, height: 568 });
  const monthly = await dialog.getByRole("spinbutton", { name: "Monthly" }).boundingBox();
  const minutes = await dialog.locator("[data-slot=input-group]").boundingBox();
  const submit = await dialog.getByRole("button", { name: "Save changes" }).boundingBox();
  assert.ok(monthly && minutes && Math.abs(monthly.x - minutes.x) < 1);
  assert.ok(submit && submit.x + submit.width <= 320 && submit.y + submit.height <= 568);
  await page.screenshot({
    path: join(directory, "backup-settings-compact.png"),
    scale: "css",
    animations: "disabled",
  });
  await page.setViewportSize(viewport);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByText(/17 daily · /).waitFor();
  await trigger.click();
  assert.equal(await interval.inputValue(), "45");
  assert.equal(await daily.inputValue(), "17");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}
