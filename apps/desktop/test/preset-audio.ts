import assert from "node:assert/strict";
import type { Locator } from "playwright-core";

export async function verifyPresetAudio(dialog: Locator, reopen: Locator) {
  const audio = () => dialog.getByRole("tab", { name: "Audio", exact: true }).click();
  const autoplay = dialog.getByRole("switch", {
    name: "Don’t play audio automatically",
    exact: true,
  });
  const replay = dialog.getByRole("switch", {
    name: "Skip question audio when replaying the answer",
    exact: true,
  });
  await audio();
  assert.equal(await autoplay.isChecked(), false);
  assert.equal(await replay.isChecked(), false);
  await autoplay.check();
  await replay.check();
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await audio();
  assert.equal(await autoplay.isChecked(), true);
  assert.equal(await replay.isChecked(), true);
  await autoplay.uncheck();
  await replay.uncheck();
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await audio();
  assert.equal(await autoplay.isChecked(), false);
  assert.equal(await replay.isChecked(), false);
  await dialog.getByRole("tab", { name: "Timer", exact: true }).click();
  const limit = dialog.getByRole("textbox", { name: "Maximum recorded answer time", exact: true });
  assert.equal(await limit.inputValue(), "60");
  await limit.fill("0");
  assert.equal(
    await dialog.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
    true,
  );
  const visible = dialog.getByRole("switch", { name: "Show review timer", exact: true });
  const stopped = dialog.getByRole("switch", {
    name: "Stop the visible timer on answer",
    exact: true,
  });
  assert.equal(await visible.isChecked(), false);
  assert.equal(await stopped.isChecked(), false);
  await visible.check();
  await stopped.check();
  await limit.fill("10");
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await dialog.getByRole("tab", { name: "Timer", exact: true }).click();
  assert.equal(await limit.inputValue(), "10");
  assert.equal(await visible.isChecked(), true);
  assert.equal(await stopped.isChecked(), true);
  await visible.uncheck();
  await stopped.uncheck();
  await limit.fill("60");
  await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
  await dialog.waitFor({ state: "hidden" });
  await reopen.click();
  await dialog.getByRole("tab", { name: "Learning", exact: true }).click();
}
