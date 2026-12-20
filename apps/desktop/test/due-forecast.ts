import { desktopLaunch, rendererCoverage } from "./renderer-coverage.ts";
import assert from "node:assert/strict";
import { mkdtemp, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { _electron } from "playwright-core";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import { seedDistributions } from "../../../packages/collection/test/fixtures/card-distributions.ts";
import { chooseOption } from "./choose-option.ts";
const directory = await mkdtemp(join(tmpdir(), "orbit-forecast-ui-"));
const path = join(directory, "User 1", "collection.anki2");
let overdueId = "";
try {
  seedDistributions(path);
  {
    using core = openCollection(path);
    const { daysElapsed: today } = core.invoke<{ daysElapsed: number }>("SchedTimingToday");
    const ids = core.invoke<{ ids: string[] }>("SearchCards", { search: "" }).ids;
    overdueId = ids[0];
    core.invoke("UpdateCards", {
      cards: ids.map((cid, i) => ({
        ...core.invoke<object>("GetCard", { cid }),
        ctype: 2,
        queue: 2,
        interval: 10,
        due: today + [-7, 0, 45, 200, 400][i],
      })),
    });
  }
  const app = await _electron.launch({
    ...desktopLaunch,
    env: { ...process.env, ORBIT_DATA_DIR: directory } as Record<string, string>,
  });
  try {
    const page = await app.firstWindow();
    await using _coverage = await rendererCoverage(page);
    page.setDefaultTimeout(10000);
    await page.getByRole("button", { name: "Statistics", exact: true }).click();
    const forecast = page.getByRole("region", { name: "Due forecast", exact: true });
    const total = forecast
      .locator("dl > div")
      .filter({ has: page.locator("dt", { hasText: /^Total$/ }) })
      .locator("dd");
    await total.getByText("1", { exact: true }).waitFor();
    const period = forecast.getByRole("combobox", { name: "Forecast period" });
    for (const [label, value] of [
      ["Next 3 months", "2"],
      ["Next year", "3"],
      ["All scheduled", "4"],
    ]) {
      await chooseOption(period, { label });
      await total.getByText(value, { exact: true }).waitFor();
    }
    await forecast.getByRole("switch", { name: "Include overdue cards" }).click();
    await total.getByText("5", { exact: true }).waitFor();
    await chooseOption(period, { label: "Next month" });
    await total.getByText("2", { exact: true }).waitFor();
    await forecast.getByRole("button", { name: "Show forecast table", exact: true }).click();
    const table = forecast.getByRole("table", { name: "Scheduled cards by due range" });
    await table.waitFor();
    const rows = table.getByRole("row");
    let sum = 0;
    for (let index = 1; index < (await rows.count()); index++) {
      const cells = rows.nth(index).getByRole("cell");
      sum += Number(await cells.nth(0).innerText());
      assert.equal(Number(await cells.nth(1).innerText()), sum);
    }
    assert.equal(sum, 2);
    await forecast.getByRole("button", { name: "Show forecast chart", exact: true }).click();
    await forecast.getByRole("figure", { name: "Scheduled cards by due day" }).waitFor();
    if (process.env.ORBIT_SCREENSHOT_DIR) {
      await mkdir(process.env.ORBIT_SCREENSHOT_DIR, { recursive: true });
      await forecast.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: join(process.env.ORBIT_SCREENSHOT_DIR, "due-forecast.png"),
        animations: "disabled",
      });
    }
    await forecast.getByRole("button", { name: "Show forecast table", exact: true }).click();
    await forecast.getByRole("button", { name: "Browse 1 cards · Day -7", exact: true }).click();
    await page.locator(`tr[data-browser-row="${overdueId}"]`).waitFor();
    assert.equal(await page.locator("tr[data-browser-row]").count(), 1);
  } finally {
    await app.close();
  }
  using reopened = openCollection(path);
  assert.equal(
    reopened.invoke<{ futureDueShowBacklog: boolean }>("GetGraphPreferences").futureDueShowBacklog,
    true,
  );
  console.log(
    "Forecast ranges, overdue toggle and saved preference verified in packaged Electron.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
