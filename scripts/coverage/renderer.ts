import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

// Both the sync and desktop suites own Playwright in their own workspaces.
interface CoveragePage {
  /** Reports whether the page can still be instrumented. */
  isClosed(): boolean;
  /** Browser instrumentation for collecting executed JavaScript ranges. */
  coverage: {
    startJSCoverage(options: { resetOnNavigation: boolean }): Promise<void>;
    stopJSCoverage(): Promise<{ url: string }[]>;
  };
}

// Capture script ranges while the page is alive. Leave the source maps on
// disk so a collection or renderer can never request them through the API.
export async function rendererCoverage(page: CoveragePage) {
  const dir = process.env.ORBIT_COVERAGE;
  if (!dir) return;
  await page.coverage.startJSCoverage({ resetOnNavigation: false });
  return {
    async [Symbol.asyncDispose]() {
      if (page.isClosed()) return;
      const entries = await page.coverage.stopJSCoverage();
      const scripts = entries.filter(({ url }) =>
        /^http:\/\/(?:127\.0\.0\.1|localhost):\d+\/(app|account|assets\/[\w-]+)\.js$/.test(url),
      );
      if (scripts.length)
        await writeFile(join(dir, randomUUID() + ".json"), JSON.stringify(scripts));
    },
  };
}
