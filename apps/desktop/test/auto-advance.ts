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

for (const [action, rating] of [
  ["ANSWER_AGAIN", 1],
  ["ANSWER_HARD", 2],
  ["ANSWER_GOOD", 3],
  ["BURY_CARD", 0],
  ["SHOW_REMINDER", -1],
] as const) {
  if (process.argv[2] && process.argv[2] !== action) continue;
  const directory = await mkdtemp(join(tmpdir(), "orbit-auto-review-"));
  const path = join(directory, "User 1", "collection.anki2");
  try {
    await mkdir(join(directory, "User 1"));
    const core = openCollection(path, { create: true });
    try {
      const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
      for (const front of ["First automatic card", "Second automatic card"]) {
        const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
        note.fields = [front, "Automatic answer"];
        core.invoke("AddNote", { deckId: 1, note });
      }
      const api = presetCommands(core),
        view = api.deckPresets({ deckId: 1 });
      api.saveDeckPreset({
        ticket: view.ticket,
        presetId: view.assigned,
        changes: {
          secondsToShowQuestion: 1.5,
          secondsToShowAnswer: 0.5,
          answerAction: "ANSWER_ACTION_" + action,
          questionAction:
            rating === -1 ? "QUESTION_ACTION_SHOW_REMINDER" : "QUESTION_ACTION_SHOW_ANSWER",
        },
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
      await page.getByRole("button", { name: "Default", exact: true }).click();
      const [review] = await Promise.all([
        waitForReviewer(app),
        page.getByRole("button", { name: "Study deck", exact: true }).click(),
      ]);
      await using _reviewCoverage = await rendererCoverage(review);
      review.setDefaultTimeout(8000);
      const show = review.getByRole("button", { name: "Show answer", exact: true });
      await show.waitFor();
      await review.waitForTimeout(1800);
      assert.equal(await show.isVisible(), true, "Auto advance must start disabled");
      await review.keyboard.press("Shift+A");
      await review.getByRole("button", { name: "Auto advance on", exact: true }).waitFor();
      await review.keyboard.press("Shift+A");
      await review
        .getByRole("button", { name: "Auto advance on", exact: true })
        .waitFor({ state: "hidden" });
      await review.getByRole("button", { name: "More", exact: true }).click();
      await review.getByRole("menuitemcheckbox", { name: "Auto advance", exact: true }).click();
      if (rating === -1) {
        await review.getByRole("status").filter({ hasText: "Question time elapsed" }).waitFor();
        assert.equal(await show.isVisible(), true);
        await show.click();
      }
      await review.getByRole("button", { name: "Good", exact: true }).waitFor();
      if (rating === -1) {
        await review.getByRole("status").filter({ hasText: "Answer time elapsed" }).waitFor();
        await review.getByRole("button", { name: "Auto advance on", exact: true }).click();
      } else {
        await review
          .frameLocator('iframe[title="Study card"]:not([inert] *)')
          .getByText("Second automatic card", { exact: true })
          .waitFor();
        await review.getByRole("button", { name: "Auto advance on", exact: true }).click();
        await review.waitForTimeout(1800);
        assert.equal(await show.isVisible(), true, "Stopping must cancel the next side timer");
      }
    } finally {
      await app.close();
    }
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const rows = db.prepare("SELECT ease FROM revlog ORDER BY id").all();
      assert.deepEqual(
        rows.map((row) => row.ease),
        rating > 0 ? [rating] : [],
      );
      const buried = db
        .prepare("SELECT count(*) AS count FROM cards WHERE queue = -3")
        .get()!.count;
      assert.equal(buried, rating === 0 ? 1 : 0);
    } finally {
      db.close();
    }
    console.log("Auto advance verified:", action);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
