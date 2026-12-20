import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import { waitForReviewer } from "./wait-for-reviewer.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { presetCommands } from "../../../packages/collection/src/native/decks/presets.ts";

for (const seconds of [0, 2]) {
  const directory = await mkdtemp(join(tmpdir(), "orbit-auto-typing-"));
  const path = join(directory, "User 1", "collection.anki2");
  try {
    const collection = await openAnkiCollection(path, { create: true });
    try {
      const type = (await collection.noteTypes()).find(
        (type) => type.name === "Basic (type in the answer)",
      )!;
      await collection.addNote({
        deckId: 1,
        noteTypeId: type.id,
        fields: { Front: "Capital of Italy", Back: "Rome" },
      });
    } finally {
      await collection.close();
    }
    const core = openCollection(path);
    try {
      const api = presetCommands(core),
        view = api.deckPresets({ deckId: 1 });
      api.saveDeckPreset({
        ticket: view.ticket,
        presetId: view.assigned,
        changes: { secondsToShowQuestion: seconds, secondsToShowAnswer: 0 },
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
      const frame = review.frameLocator('iframe[title="Study card"]');
      const input = frame.locator("#typeans");
      await input.fill("Rope");
      await input.press("Shift+A");
      assert.equal(
        await input.inputValue(),
        "RopeA",
        "Typing A must not activate the review shortcut",
      );
      assert.equal(
        await review.getByRole("button", { name: "Auto advance on", exact: true }).count(),
        0,
      );
      await input.fill("Rope");
      await frame.locator("body").click({ position: { x: 5, y: 5 } });
      await review.keyboard.press("Shift+A");
      await review.getByRole("button", { name: "Auto advance on", exact: true }).waitFor();
      const show = review.getByRole("button", { name: "Show answer", exact: true });
      if (!seconds) {
        await review.waitForTimeout(2300);
        assert.equal(
          await show.isVisible(),
          true,
          "Zero question duration must leave the question visible",
        );
        await show.click();
      }
      await review.getByRole("button", { name: "Good", exact: true }).waitFor();
      assert.match(await frame.locator("#typeans").innerText(), /Rope/);
      assert.match(await frame.locator("#typeans").innerText(), /Rome/);
      await review.waitForTimeout(2300);
      assert.equal(
        await review.getByRole("button", { name: "Good", exact: true }).isVisible(),
        true,
        "Zero answer duration must not grade or bury",
      );
      console.log("Typed answer and iframe shortcut verified; question duration:", seconds);
    } finally {
      await app.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
