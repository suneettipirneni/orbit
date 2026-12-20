import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";

for (const mode of ["stopped", "running", "hidden"] as const) {
  const base = await mkdtemp(join(tmpdir(), "orbit-packaged-timer-"));
  const path = join(base, "User 1", "collection.anki2");
  try {
    await mkdir(join(base, "User 1"));
    const core = openCollection(path, { create: true });
    try {
      const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
      for (const title of ["First timer card", "Second timer card"]) {
        const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
        note.fields = [title, "Timer answer"];
        core.invoke("AddNote", { deckId: 1, note });
      }
      const api = presetCommands(core),
        view = api.deckPresets({ deckId: 1 });
      api.saveDeckPreset({
        ticket: view.ticket,
        presetId: view.assigned,
        changes: {
          showTimer: mode !== "hidden",
          stopTimerOnAnswer: mode === "stopped",
          capAnswerTimeToSecs: mode === "stopped" ? 10 : 3,
        },
      });
    } finally {
      core.close();
    }
    const app = await _electron.launch({
      ...desktopLaunch,
      env: { ...process.env, ORBIT_DATA_DIR: base } as Record<string, string>,
    });
    try {
      const page = await app.firstWindow();
      await using _coverage = await rendererCoverage(page);
      await page.getByRole("button", { name: "Default", exact: true }).click();
      const [review] = await Promise.all([
        waitForReviewer(app),
        page.getByRole("button", { name: "Study deck", exact: true }).click(),
      ]);
      await using _reviewCoverage = await rendererCoverage(review);
      review.setDefaultTimeout(8000);
      const timer = review.getByRole("timer", { name: "Review timer" });
      const show = review.getByRole("button", { name: "Show answer", exact: true });
      await show.waitFor();
      if (mode === "hidden") {
        assert.equal(await timer.count(), 0);
        await show.click();
        assert.equal(await timer.count(), 0);
      } else {
        await review.waitForFunction(() =>
          document.querySelector('[role="timer"]')?.textContent?.includes("0:01"),
        );
        await show.click();
        if (mode === "stopped") {
          await timer.locator("span").waitFor();
          const frozen = await timer.innerText();
          await review.waitForTimeout(2200);
          assert.equal(await timer.innerText(), frozen);
          await review.getByRole("button", { name: "Edit note", exact: true }).click();
          const editor = page.getByRole("dialog", { name: "Edit note", exact: true });
          await editor.getByRole("textbox", { name: "Back", exact: true }).fill("Edited answer");
          await editor.getByRole("button", { name: "Save changes", exact: true }).click();
          await editor.waitFor({ state: "hidden" });
          await review
            .frameLocator('iframe[title="Study card"]')
            .locator("#qa")
            .filter({ hasText: "Edited answer" })
            .waitFor();
          assert.equal(
            await timer.innerText(),
            frozen,
            "Editing must not restart the paused display",
          );
        } else {
          await review.waitForFunction(() =>
            document.querySelector('[role="timer"]')?.textContent?.includes("0:03"),
          );
          await review.waitForTimeout(1100);
          assert.equal((await timer.innerText()).trim(), "0:03");
        }
      }
      if (process.env.ORBIT_SCREENSHOT_DIR) {
        await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
        await review.screenshot({
          path: join(process.env.ORBIT_SCREENSHOT_DIR, `review-timer-${mode}.png`),
          animations: "disabled",
          scale: "css",
        });
      }
      await review.getByRole("button", { name: "Easy", exact: true }).click();
      await show.waitFor();
      if (mode !== "hidden")
        assert.equal(
          (await timer.innerText()).trim(),
          "0:00",
          "Next card resets the visible timer",
        );
      const db = new DatabaseSync(path, { readOnly: true });
      try {
        const row = db.prepare("SELECT time FROM revlog ORDER BY id DESC LIMIT 1").get()!;
        if (mode === "stopped")
          assert.ok(Number(row.time) >= 3000 && Number(row.time) <= 10000, JSON.stringify(row));
        if (mode === "running") assert.equal(Number(row.time), 3000);
      } finally {
        db.close();
      }
    } finally {
      await app.close();
    }
    console.log(`Packaged review timer: ${mode}, grading and reset verified.`);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}
