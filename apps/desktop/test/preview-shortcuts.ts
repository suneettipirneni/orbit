import assert from "node:assert/strict";
import type { Page, ElectronApplication } from "playwright-core";

export async function verifyPreviewReplay(page: Page) {
  const frame = page.frameLocator('iframe[title="Card content"]');
  const body = frame.locator("body");
  await body.evaluate(() => {
    const playback = (
      window as unknown as { orbitPlayback: { play: (...args: unknown[]) => void } }
    ).orbitPlayback;
    const original = playback.play;
    document.body.dataset.replays = "0";
    playback.play = (...args) => {
      document.body.dataset.replays = String(Number(document.body.dataset.replays) + 1);
      original(...args);
    };
  });
  const count = () => body.getAttribute("data-replays");
  await body.click();
  await page.keyboard.press("r");
  await frame.locator('body[data-replays="1"]').waitFor();
  await page.locator("h1").click();
  await page.keyboard.press("r");
  await frame.locator('body[data-replays="2"]').waitFor();
  // Typing inside imported card controls must not become an audio shortcut.
  await body.evaluate(() => {
    const input = document.createElement("input");
    input.id = "preview-shortcut-input";
    document.body.append(input);
  });
  await frame.locator("#preview-shortcut-input").fill("ca");
  await frame.locator("#preview-shortcut-input").press("r");
  assert.equal(await frame.locator("#preview-shortcut-input").inputValue(), "car");
  assert.equal(await count(), "2");
  await frame.locator("#preview-shortcut-input").press("b");
  assert.equal(await frame.locator("#preview-shortcut-input").inputValue(), "carb");
  await frame.locator("#preview-shortcut-input").press("Enter");
  assert.ok(await page.getByRole("button", { name: "Show back" }).isVisible());
  assert.equal(
    await page.getByRole("checkbox", { name: "Back side only" }).getAttribute("aria-checked"),
    "false",
  );
  await frame.locator("#preview-shortcut-input").evaluate((element) => element.remove());
}

export async function verifyPreviewClose(
  app: ElectronApplication,
  page: Page,
  focus: "frame" | "chrome",
) {
  if (focus === "frame")
    await page.frameLocator('iframe[title="Card content"]').locator("body").click();
  else await page.locator("h1").click();
  const closed = page.waitForEvent("close", { timeout: 10000 });
  const window = await app.browserWindow(page);
  await window.evaluate((preview) => {
    preview.webContents.sendInputEvent({
      type: "keyDown",
      keyCode: "P",
      modifiers: [process.platform === "darwin" ? "meta" : "control", "shift"],
    });
  });
  await closed;
}
