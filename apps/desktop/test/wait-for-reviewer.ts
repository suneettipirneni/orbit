import { setTimeout as delay } from "node:timers/promises";
import type { ElectronApplication } from "playwright-core";

// The reviewer may already exist when the user activates Study. Wait for
// its session, independently of whether this was a cold or prepared launch.
export async function waitForReviewer(app: ElectronApplication, standby = false) {
  const deadline = Date.now() + 20000;
  do {
    const reviewer = app.windows().find((page) => {
      if (page.isClosed() || !page.url()) return false;
      const url = new URL(page.url());
      return url.pathname === "/study-review" && (standby || url.searchParams.has("id"));
    });
    if (reviewer) return reviewer;
    await delay(20);
  } while (Date.now() < deadline);
  throw Error("Reviewer did not open");
}
