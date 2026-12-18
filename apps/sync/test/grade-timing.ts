import type { gradeReceipts } from "./grade-receipts.ts";
import type { Page } from "playwright-core";

// Measure in Chromium's own clock. A successful request or an empty
// frame doesn't count. Sample again one frame after an enabled button
// and rendered question coexist, giving the browser a paint opportunity.
export async function gradeTiming(page: Page, receipts: ReturnType<typeof gradeReceipts>) {
  await page.evaluate(() => {
    const before = document.querySelector('.study-stage[data-rendered="answer"]');
    if (!before) throw Error("Reveal the answer before timing a grade.");
    const start = (event: KeyboardEvent) => {
      if (event.key !== "4") return;
      window.removeEventListener("keydown", start, true);
      const pressed = performance.now();
      let feedback = 0,
        feedbackFrame = 0,
        ready = 0,
        blanks = 0;
      const observer = new MutationObserver(() => {
        if (!feedback && before.querySelector(".study-grade[data-selected]"))
          feedback = performance.now() - pressed;
      });
      observer.observe(before, {
        subtree: true,
        attributes: true,
        attributeFilter: ["data-selected"],
      });
      // A mounted stage can still have a transparent iframe while
      // it waits for the sandbox. Count that as blank unless the
      // outgoing answer is actually visible over it.
      const visible = (stage: Element | null) =>
        stage?.querySelector('iframe[title="Study card"]')?.checkVisibility({
          opacityProperty: true,
          visibilityProperty: true,
        });
      const sample = () => {
        const now = performance.now();
        if (
          !feedbackFrame &&
          feedback &&
          before.isConnected &&
          before.querySelector(".study-grade[data-selected]")
        )
          feedbackFrame = now - pressed;
        const next = document.querySelector('.study-stage[data-rendered="question"]');
        const button = next?.querySelector('button[title="Show answer (Space)"]:enabled');
        if (button && button.getClientRects().length && visible(next) && !before.isConnected) {
          if (ready) {
            observer.disconnect();
            performance.measure("orbit:sample", {
              start: pressed,
              end: now,
              detail: { feedback, feedbackFrame, ready, blanks, frame: now - pressed },
            });
            return;
          }
          ready = now - pressed;
        } else {
          ready = 0;
          if (!visible(before) && !visible(next)) blanks++;
        }
        if (now - pressed < 5000) requestAnimationFrame(sample);
        else observer.disconnect();
      };
      requestAnimationFrame(sample);
    };
    performance.clearMeasures("orbit:sample");
    window.addEventListener("keydown", start, true);
  });
  const dispatch = performance.now();
  await page.keyboard.press("4");
  const result = await page.waitForFunction(
    () => {
      const entry = performance.getEntriesByName("orbit:sample")[0] as
        | PerformanceMeasure
        | undefined;
      return entry?.detail as
        | { feedback: number; feedbackFrame: number; ready: number; frame: number; blanks: number }
        | undefined;
    },
    undefined,
    { timeout: 6000 },
  );
  const frames = await result.jsonValue();
  if (!frames) throw Error("Missing browser grade sample");
  return { ...frames, ...receipts.measure(dispatch) };
}
