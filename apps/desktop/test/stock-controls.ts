import assert from "node:assert/strict";
import { join } from "node:path";
import type { Page } from "playwright-core";

export async function verifyStockControls(page: Page, directory: string) {
  const action = page.getByRole("button", { name: "Start studying Astronomy", exact: true });
  const quickStudy = page.getByRole("button", { name: "Study Astronomy", exact: true });
  assert.equal(await quickStudy.count(), 1);
  const create = page.getByRole("button", { name: "New deck", exact: true });
  assert.equal(await action.getAttribute("data-slot"), "button");
  const fonts = await page.evaluate(() => ({
    root: getComputedStyle(document.documentElement).fontSize,
    body: getComputedStyle(document.body).fontSize,
  }));
  assert.deepEqual(fonts, { root: "16px", body: "13px" });
  const borders = await page.evaluate(() => {
    const rows = document.querySelectorAll('[data-slot="table-row"]');
    const row = Array.from(rows).find(
      (el) => parseFloat(getComputedStyle(el).borderBottomWidth) > 0,
    );
    const sidebar = document.querySelector('[data-slot="sidebar-container"]');
    if (!row || !sidebar) throw Error("Missing stock table or sidebar");
    return [getComputedStyle(row).borderBottomColor, getComputedStyle(sidebar).borderRightColor];
  });
  assert.deepEqual(borders, ["rgb(37, 38, 43)", "rgb(44, 45, 50)"]);
  const colors = await action.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      background: style.backgroundColor,
      brand: style.getPropertyValue("--color-action"),
      text: style.color,
      image: style.backgroundImage,
    };
  });
  assert.match(colors.image, /^linear-gradient/);
  assert.equal(colors.text, "rgb(255, 255, 255)");
  assert.equal(
    colors.background,
    await action.evaluate((el, brand) => {
      const sample = document.createElement("span");
      sample.style.color = brand;
      el.append(sample);
      const color = getComputedStyle(sample).color;
      sample.remove();
      return color;
    }, colors.brand),
  );
  await create.click();
  const dialog = page.getByRole("dialog", { name: "New deck" });
  assert.equal(await dialog.getAttribute("data-slot"), "dialog-content");
  assert.equal(await dialog.locator('[data-slot="dialog-footer"]').count(), 1);
  assert.match(
    await page
      .locator('[data-slot="dialog-overlay"]')
      .evaluate((el) => getComputedStyle(el).backdropFilter),
    /blur/,
  );
  await page.screenshot({ path: join(directory, "new-deck-dialog.png") });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}
