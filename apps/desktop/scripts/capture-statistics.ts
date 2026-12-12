import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron } from "playwright-core";
import { root } from "@orbit/collection";
import { seedHourlyReviews } from "../../../packages/collection/test/fixtures/hourly-reviews.ts";
const profile = await mkdtemp(join(tmpdir(), "orbit-statistics-capture-"));
const out = process.env.ORBIT_SCREENSHOT_DIR ?? "/tmp/orbit-latest-screens";
try {
  seedHourlyReviews(join(profile, "User 1", "collection.anki2"));
  await mkdir(out, { recursive: true });
  const app = await _electron.launch({
    colorScheme: null,
    executablePath: join(root, "apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit"),
    env: { ...process.env, ORBIT_DATA_DIR: profile } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await (await app.browserWindow(page)).evaluate((win) => win.setContentSize(1360, 1000));
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    await page.getByRole("button", { name: /^Reviews \d/ }).waitFor();
    await page.getByRole("table", { name: "Daily reviews" }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: join(out, "11-statistics.png"),
      scale: "css",
      animations: "disabled",
    });
  } finally {
    await app.close();
  }
} finally {
  await rm(profile, { recursive: true, force: true });
}
