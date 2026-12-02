import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyTransfer(page: Page, directory: string, title: string, stop: boolean) {
  const transfer = page.getByRole("dialog", { name: title });
  await transfer.waitFor({ timeout: 8000 });
  const control = transfer.getByRole("button", { name: "Stop sync" });
  const box = await control.boundingBox();
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert.ok(
    box &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.x + box.width <= viewport.width &&
      box.y + box.height <= viewport.height,
  );
  await page.screenshot({
    path: join(directory, title.split(" ")[0].toLowerCase() + "-progress.png"),
    scale: "css",
    animations: "disabled",
  });
  if (stop) {
    await control.click();
    await transfer.waitFor({ state: "hidden", timeout: 8000 });
  }
}
