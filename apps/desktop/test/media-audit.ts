import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { root } from "@orbit/collection";
import type { Locator, Page } from "playwright-core";

async function lunarClip(page: Page) {
  const source = await readFile(
    join(root, "apps/desktop/test/fixtures/lunar-phases.png"),
    "base64",
  );
  const bytes = await page.evaluate(async (source) => {
    const image = new Image();
    image.src = "data:image/png;base64," + source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d")!;
    const stream = canvas.captureStream(15);
    const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => parts.push(event.data);
    const done = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start();
    for (let i = 0; i < 12; i++) {
      ctx.drawImage(image, 0, 0);
      ctx.fillStyle = "#66c2ff";
      ctx.fillRect(0, canvas.height - 3, (canvas.width * (i + 1)) / 12, 3);
      await new Promise((resolve) => setTimeout(resolve, 65));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach((track) => track.stop());
    return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
  }, source);
  return { name: "Lunar phases.webm", mimeType: "video/webm", buffer: Buffer.from(bytes) };
}

export async function verifyMedia(page: Page, dialog: Locator, back: Locator, directory: string) {
  await back.focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  const record = dialog.getByRole("button", { name: "Record audio", exact: true });
  await record.click();
  await dialog.getByRole("button", { name: "Cancel recording" }).click();
  assert.equal(await back.locator("[data-sound]").count(), 0);
  await back.focus();
  await record.click();
  await dialog.getByText("Recording 0:01", { exact: true }).waitFor();
  await dialog.screenshot({ path: join(directory, "record-audio.png") });
  await dialog.getByRole("button", { name: "Stop and insert recording" }).click();
  const audio = back.getByRole("button", { name: /Preview recording-/i });
  await audio.waitFor();
  await audio.click();
  await page.waitForFunction(
    () =>
      (document.querySelector<HTMLAudioElement>(".attachment-player audio")?.readyState ?? 0) >= 2,
  );
  await dialog.getByRole("button", { name: "Close media preview" }).click();
  await back.focus();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  const clip = await lunarClip(page);
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Attach video" }).click();
  await (await chooser).setFiles(clip);
  await back.getByRole("button", { name: /^Preview Lunar phases\.webm$/i }).click();
  await page.waitForFunction(
    () =>
      (document.querySelector<HTMLVideoElement>(".attachment-player video")?.videoWidth ?? 0) > 0,
  );
  await dialog.screenshot({ path: join(directory, "editor-video.png") });
  await dialog.getByRole("button", { name: "Close media preview" }).click();
}
