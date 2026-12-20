import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { seedHistory } from "../../../packages/collection/test/fsrs-history.ts";

const directory = await mkdtemp(join(tmpdir(), "orbit-batch-packaged-"));
const path = join(directory, "User 1", "collection.anki2");
let previous: number[];
try {
  const core = openCollection(path, { create: true });
  try {
    const source = core.invoke<{
      allConfig: { config: { id: string; name: string; config: { fsrsParams6: number[] } } }[];
      defaults: { config: { fsrsParams6: number[] } };
    }>("GetDeckConfigsForUpdate", { did: 1 });
    const preset = source.allConfig[0].config;
    preset.config.fsrsParams6 = [...source.defaults.config.fsrsParams6];
    preset.config.fsrsParams6[2] = 0.01;
    previous = preset.config.fsrsParams6;
    core.invoke("UpdateDeckConfigs", {
      targetDeckId: 1,
      configs: [{ ...preset, id: "0", name: "Unused preset" }, preset],
      fsrs: true,
    });
    seedHistory(core);
    core.invoke("SetConfigJson", {
      key: "lastFsrsOptimize",
      valueJson: Buffer.from("123").toString("base64"),
      undoable: true,
    });
  } finally {
    core.close();
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Default").click();
    await button("Deck options").click();
    const options = page.getByRole("dialog", { name: "Deck options", exact: true });
    await options.getByRole("tab", { name: "FSRS", exact: true }).click();
    await options.getByRole("button", { name: "Optimize all", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Optimize all presets", exact: true });
    await dialog.getByRole("button", { name: "Run optimization", exact: true }).click();
    await dialog.getByText("Ready to apply", { exact: true }).waitFor();
    await dialog.getByText("No review history", { exact: true }).waitFor();
    assert.match(await dialog.getByRole("row").filter({ hasText: "Default" }).innerText(), /28/);
    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "batch-optimization.png"),
        animations: "disabled",
      });
    }
    await dialog.getByRole("button", { name: "Apply parameters", exact: true }).click();
    await options.waitFor({ state: "hidden" });
  } finally {
    await app.close();
  }
  const reopened = openCollection(path);
  try {
    const date = reopened.invoke<{ json: string }>("GetConfigJson", { val: "lastFsrsOptimize" });
    assert.notEqual(Buffer.from(date.json, "base64").toString(), "123");
    const saved = reopened.invoke<{
      allConfig: { config: { name: string; config: { fsrsParams6: number[] } } }[];
    }>("GetDeckConfigsForUpdate", { did: 1 });
    assert.notDeepEqual(
      saved.allConfig.find((entry) => entry.config.name === "Default")!.config.config.fsrsParams6,
      previous,
    );
    assert.deepEqual(
      saved.allConfig.find((entry) => entry.config.name === "Unused preset")!.config.config
        .fsrsParams6,
      previous,
    );
  } finally {
    reopened.close();
  }
  console.log(
    "Batch dialog fitted real history, reported unused preset and persisted applied parameters.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
