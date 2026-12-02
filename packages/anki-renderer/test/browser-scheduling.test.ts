import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { schedulingProgram, type SchedulingStates } from "../src/scheduling/program.ts";
import { transformScheduling } from "../src/node/study/custom-scheduling/transform.ts";

// Compatibility evidence for the shared program, not a claim that the desktop
// queue already executes scheduling rules in its card frame.
test("FSRS diagnostics execute against a real card DOM with identical scheduling results", async (t) => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ORBIT_TEST_CHROME || undefined,
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main id="qa">What does stellar parallax measure?</main>');
  const source = readFileSync(
    new URL("./fixtures/fsrs4anki/scheduler.txt", import.meta.url),
    "utf8",
  );
  const states: SchedulingStates = {
    current: { normal: { new: { position: 1 } } },
    again: { normal: { learning: { scheduledSecs: 60 } } },
    hard: { normal: { learning: { scheduledSecs: 90 } } },
    good: { normal: { review: { scheduledDays: 1 } } },
    easy: { normal: { review: { scheduledDays: 4 } } },
  };
  const context = { deckName: "Default", seed: "42" };
  const expected = transformScheduling(source, states, context, "{}");
  const program = schedulingProgram(
    source.replace("const display_memory_state = false;", "const display_memory_state = true;"),
    states,
    context,
    "{}",
  );
  for (let run = 0; run < 2; run++) {
    const result = JSON.parse(await page.evaluate(program));
    assert.deepEqual(result, expected);
    assert.equal(await page.locator("#FSRS_status").count(), 1);
    assert.match(await page.locator("#FSRS_status").innerText(), /FSRS enabled/);
    assert.equal(
      await page.locator("#qa").evaluate((el) => (el as HTMLElement).style.minHeight),
      "50vh",
    );
  }
  assert.equal(await page.locator("#qa").innerText(), "What does stellar parallax measure?");
});
