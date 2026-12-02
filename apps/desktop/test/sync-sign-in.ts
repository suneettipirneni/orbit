import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifySyncSignIn(page: Page, directory: string) {
  const trigger = page.getByRole("button", { name: "Sign in to sync", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Sign in to sync" });
  const account = dialog.getByLabel("AnkiWeb email");
  const password = dialog.getByLabel("Password", { exact: true });
  await account.waitFor();
  await account.and(page.locator(":focus")).waitFor({ state: "attached", timeout: 3000 });
  assert.equal(await password.getAttribute("type"), "password");
  await account.fill("student@example.com");
  await page.screenshot({
    path: join(directory, "sync-sign-in.png"),
    scale: "css",
    animations: "disabled",
  });
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  await page.setViewportSize({ width: 320, height: 480 });
  await dialog.getByRole("button", { name: "Sign in and sync" }).click();
  await dialog.getByRole("alert").getByText("Enter your password.").waitFor();
  assert.equal(await password.getAttribute("aria-invalid"), "true");
  assert.equal(await password.getAttribute("aria-describedby"), "sync-field-error");
  const box = await dialog.boundingBox();
  assert.ok(
    box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 320 && box.y + box.height <= 480,
  );
  await page.screenshot({
    path: join(directory, "sync-sign-in-compact.png"),
    scale: "css",
    animations: "disabled",
  });
  await password.fill("unsent example");
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize(viewport);
  await trigger.and(page.locator(":focus")).waitFor({ state: "attached", timeout: 3000 });
  await trigger.click();
  assert.equal(await password.inputValue(), "");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
}
