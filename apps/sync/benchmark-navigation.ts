import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";
import { startWorkspaceEngine } from "../../packages/collection/src/native/engine.ts";
import { listen } from "../api/src/server.ts";
import { fixture } from "./test/fixture.ts";
import { profile, seed } from "./test/navigation/profile.ts";
import { navigation, search } from "./test/navigation/timing.ts";

const repetitions = Number(process.env.ORBIT_NAV_SAMPLES ?? 500);
const launches = Number(process.env.ORBIT_NAV_LAUNCHES ?? 2);
assert([repetitions, launches].every((n) => Number.isSafeInteger(n) && n > 0));
function summary(values: number[]) {
  const ordered = values.toSorted((a, b) => a - b);
  const at = (p: number) => +ordered[Math.ceil(ordered.length * p) - 1].toFixed(1);
  return { n: ordered.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

test("navigation through the production workspace", async (t) => {
  const group = fixture(t);
  const source = seed(group.mac);
  for (const mode of ["local", "healthy", "offline", "stalled"] as const) {
    const { databasePath, close } = await profile(group, source, mode);
    const runs = [];
    const searches: number[] = [];
    for (let i = 0; i < launches; i++) {
      const engine = startWorkspaceEngine({ databasePath, profile: "Benchmark" });
      // Hold both exchange calls past the final frame. No retry timeout
      // can make a blocked render look responsive under this condition.
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const api = await listen(
        mode !== "stalled"
          ? engine.call
          : async (command, input) => {
              if (command === "orbitSyncStep" || command === "orbitMediaStep") {
                await gate;
                throw Error("End of stalled run");
              }
              return engine.call(command, input);
            },
        false,
      );
      const chrome = await chromium.launch({ channel: "chrome", headless: true });
      try {
        const page = await chrome.newPage({
          viewport: { width: 1360, height: 900 },
          reducedMotion: "reduce",
        });
        const replies: number[] = [];
        page.on("response", (res) => {
          if (
            res.url().endsWith("/api") &&
            res.request().postDataJSON().command === "orbitSyncStep"
          )
            replies.push(res.status());
        });
        if (!i) console.log("Chrome", chrome.version());
        const errors: string[] = [];
        const requests: Record<string, number> = {};
        page.on("pageerror", (e) => errors.push(e.message));
        page.on("request", (req) => {
          if (req.url().endsWith("/api")) {
            const { command } = req.postDataJSON();
            requests[command] = (requests[command] ?? 0) + 1;
          }
        });
        await page.goto(api.url, { waitUntil: "domcontentloaded" });
        await page.locator('[data-destination="Deck library"]').first().waitFor();
        const result = await navigation(page, repetitions);
        const grids = requests.browseCardGrid;
        searches.push(...(await search(page)));
        // Searches use a different result set but the same sidebar. No
        // writes occur in this fixture, so extra reads indicate lost reuse.
        assert.equal(grids, 1);
        assert.equal(requests.browserSidebarCatalog, 1);
        assert.deepEqual(errors, []);
        if (mode === "healthy") assert(replies.includes(200), JSON.stringify(replies));
        if (mode === "offline")
          assert(replies.includes(400) && !replies.includes(200), JSON.stringify(replies));
        assert.equal(!!requests.orbitSyncStep, mode !== "local");
        if (mode === "stalled") {
          assert(requests.orbitMediaStep > 0);
          assert.deepEqual(replies, []);
        }
        runs.push(result);
        console.log(
          JSON.stringify({
            mode,
            i,
            cold: result.cold,
            firstBrowser: result.firstBrowser,
            firstReturn: result.firstReturn,
            stats: result.stats,
            grids,
            replies: replies.length,
            requests,
          }),
        );
      } finally {
        release();
        await chrome.close();
        await api.close();
        engine.close();
        await engine.closed;
      }
    }
    await close?.();
    console.log(
      JSON.stringify({
        mode,
        search: summary(searches),
        browser: summary(runs.flatMap((r) => r.browser)),
        library: summary(runs.flatMap((r) => r.decks)),
      }),
    );
  }
});
