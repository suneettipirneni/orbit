import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { root } from "@orbit/collection";
import { openAnkiCollection } from "@orbit/anki-renderer/node";

const waitForAudio = process.argv[2] !== "no-wait";
const nativeFocus = process.argv.includes("--native-focus");
const directory = await mkdtemp(join(tmpdir(), "orbit-auto-audio-"));
try {
  const collection = await openAnkiCollection(join(directory, "User 1", "collection.anki2"), {
    create: true,
  });
  try {
    const wav = Buffer.alloc(16044, 128);
    wav.write("RIFF", 0);
    wav.writeUInt32LE(16036, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(8000, 28);
    wav.writeUInt16LE(1, 32);
    wav.writeUInt16LE(8, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(16000, 40);
    await collection.writeMedia("two-seconds.wav", wav);
    const type = (await collection.noteTypes()).find((type) => type.name === "Basic")!;
    for (const title of ["Listen first", "Listen second"])
      await collection.addNote({
        deckId: 1,
        noteTypeId: type.id,
        fields: {
          Front: title + " [sound:two-seconds.wav] [sound:two-seconds.wav]",
          Back: "Audio finished",
        },
      });
  } finally {
    await collection.close();
  }
  // The sync suite runs against this checkout before packaging a Mac app.
  const electron = process.env.ORBIT_TEST_ELECTRON;
  const app = await _electron.launch({
    executablePath: electron ?? join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    args: electron ? [join(root, "apps/desktop")] : [],
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    page.setDefaultTimeout(8000);
    const button = (name: string) => page.getByRole("button", { name, exact: true });
    await button("Default").click();
    await button("Deck options").click();
    const dialog = page.getByRole("dialog", { name: "Deck options", exact: true });
    await dialog.getByRole("tab", { name: "Timer", exact: true }).click();
    const duration = dialog.getByRole("textbox", { name: "Question duration", exact: true });
    await duration.fill("-1");
    assert.equal(
      await dialog.getByRole("button", { name: "Save changes", exact: true }).isDisabled(),
      true,
    );
    await duration.fill("0.5");
    if (!waitForAudio)
      await dialog.getByRole("switch", { name: "Wait for audio to finish", exact: true }).click();
    await dialog.getByRole("button", { name: "Save changes", exact: true }).click();
    await dialog.waitFor({ state: "hidden" });
    await button("Deck options").click();
    await dialog.getByRole("tab", { name: "Timer", exact: true }).click();
    assert.equal(await duration.inputValue(), "0.5");
    assert.equal(
      await dialog
        .getByRole("switch", { name: "Wait for audio to finish", exact: true })
        .isChecked(),
      waitForAudio,
    );
    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
      await page.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "auto-advance-settings.png"),
        animations: "disabled",
      });
    }
    await page.keyboard.press("Escape");
    const [review] = await Promise.all([waitForReviewer(app), button("Study deck").click()]);
    review.setDefaultTimeout(8000);
    const show = review.getByRole("button", { name: "Show answer", exact: true });
    await show.waitFor();
    const activate = async () => {
      await review.getByRole("button", { name: "More", exact: true }).click();
      await review.getByRole("menuitemcheckbox", { name: "Auto advance", exact: true }).click();
    };
    await activate();
    if (process.env.ORBIT_SCREENSHOT_DIR)
      await review.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "auto-advance-review.png"),
        animations: "disabled",
      });
    if (!waitForAudio) {
      await review.getByRole("button", { name: "Good", exact: true }).waitFor({ timeout: 1800 });
    } else {
      await review.waitForTimeout(1100);
      assert.equal(
        await show.isVisible(),
        true,
        "The expired timer must wait for the full audio sequence",
      );
    }
    await review.getByRole("button", { name: "Good", exact: true }).waitFor();
    assert.equal(await review.getByRole("button", { name: "Bury until tomorrow" }).count(), 0);
    await review.getByRole("button", { name: "Auto advance on", exact: true }).click();
    await review.getByRole("button", { name: "Good", exact: true }).click();
    await show.waitFor();
    await activate();
    const viewer = await app.browserWindow(review);
    if (nativeFocus) {
      await app.evaluate(({ app }) => app.focus({ steal: true }));
      await viewer.evaluate((win) => win.focus());
      for (let attempt = 0; attempt < 40; attempt++) {
        if (await viewer.evaluate((win) => win.isFocused())) break;
        await review.waitForTimeout(50);
      }
      assert.equal(
        await viewer.evaluate((win) => win.isFocused()),
        true,
        "Review must have real native focus",
      );
      execFileSync("open", ["-a", "Finder"]);
    } else {
      // Headless coverage exercises IPC; --native-focus switches real Mac applications.
      await viewer.evaluate((win) => win.emit("blur"));
    }
    await review
      .getByRole("button", { name: "Auto advance on", exact: true })
      .waitFor({ state: "hidden" });
    if (nativeFocus) {
      assert.equal(await viewer.evaluate((win) => win.isFocused()), false);
      await app.evaluate(({ app }) => app.focus({ steal: true }));
    }
    await viewer.evaluate((win) => win.focus());
    await review.waitForTimeout(4500);
    assert.equal(await show.isVisible(), true, "Refocusing must not silently restart auto advance");
    console.log(
      `Fractional settings, audio wait=${waitForAudio}, manual grading and ${nativeFocus ? "real Mac app-switch" : "IPC"} focus-loss cancellation verified.`,
    );
  } finally {
    await app.close();
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
