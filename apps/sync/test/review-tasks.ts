import type { Page } from "playwright-core";

// Observe the whole study loop. A task between keypresses can delay
// the next input without appearing in a keydown-to-paint sample.
// The browser cannot reliably attribute a task to a particular sync
// operation, so report every long task, even with replication disabled.
export async function observeReviewTasks(page: Page) {
  const stop = await page.evaluateHandle(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes("longtask"))
      throw Error("This browser cannot measure long tasks");
    const durations: number[] = [];
    const record = (entries: PerformanceEntry[]) => {
      for (const entry of entries) durations.push(entry.duration);
    };
    const observer = new PerformanceObserver((list) => record(list.getEntries()));
    observer.observe({ type: "longtask" });
    return () => {
      // The last task may have finished before its callback ran.
      record(observer.takeRecords());
      observer.disconnect();
      return durations;
    };
  });
  return async () => {
    try {
      return await stop.evaluate((finish) => finish());
    } finally {
      await stop.dispose();
    }
  };
}
