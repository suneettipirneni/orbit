import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function verifyDeckCustomizer(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const dialog = page.getByRole("dialog", { name: "Customize deck" });
  const cover = page.locator('.queue [aria-label="Geology"] .deck-cover');
  const original = await cover.getAttribute("data-cover");
  await button("Edit deck cover").click();
  await button("Shuffle cover").click();
  assert.notEqual(
    await dialog.locator(".cover-stage .deck-cover").getAttribute("data-cover"),
    original,
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await cover.getAttribute("data-cover"), original);

  await button("Geology").click();
  await button("Customize deck").click();
  for (const [feature, choice] of [
    ["Design", "Contours"],
    ["Symbol", "Geology"],
    ["Color", "Coral"],
    ["Title", "Serif"],
  ]) {
    await dialog.getByRole("tab", { name: feature }).click();
    await dialog.getByRole("radio", { name: choice, exact: true }).check();
  }
  const chosen =
    '[data-cover="amber"][data-scene="contours"][data-symbol="geology"][data-lettering="serif"]';
  await dialog.locator(".cover-stage " + chosen).waitFor();
  assert.equal(await cover.getAttribute("data-cover"), original);
  await button("Save").click();
  await button("Geology").locator(chosen).waitFor();
  await button("Close details").click();
  await page.locator(".session-card " + chosen).waitFor();
  assert.equal(await page.locator(".session-card .cover-title").textContent(), "Geology");
  assert.equal(await cover.locator(".cover-title").count(), 0);
  return chosen;
}
