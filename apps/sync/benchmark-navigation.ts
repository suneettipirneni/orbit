import { frameSamples, traceFrames } from "./test/navigation/frames.ts";
import { ownerDiagnostics, rendererDiagnostics } from "./test/navigation/diagnostics.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright-core";
import { startWorkspaceEngine } from "../../packages/collection/src/native/engine.ts";
import { listen } from "../api/src/server.ts";
import { fixture } from "./test/fixture.ts";
import { modes, profile, seed } from "./test/navigation/profile.ts";
import { navigation, search } from "./test/navigation/timing.ts";

const frames = process.env.ORBIT_NAV_FRAMES === "1";
if (frames && process.env.ORBIT_NAV_TRACE === "1")
  throw Error("Capture frame and forced-layout traces separately");
const repetitions = Number(process.env.ORBIT_NAV_SAMPLES ?? (frames ? 24 : 500));
const launches = Number(process.env.ORBIT_NAV_LAUNCHES ?? 2);
assert([repetitions, launches].every((n) => Number.isSafeInteger(n) && n > 0));
function summary(values: number[]) {
  const ordered = values.toSorted((a, b) => a - b);
  const at = (p: number) => +ordered[Math.ceil(ordered.length * p) - 1].toFixed(1);
  return { n: ordered.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

for (const mode of modes) {
  test("navigation " + mode, async (t) => {
    const source = seed(fixture(t).mac);
    const runs = [];
    const searches: number[] = [];
    for (let i = 0; i < launches; i++) {
      const { databasePath, network, loss } = await profile(fixture(t), source, mode);
      const owner = process.env.ORBIT_NAV_TRACE === "1" ? ownerDiagnostics() : undefined;
      const engine = startWorkspaceEngine(
        { databasePath, profile: "Benchmark" },
        undefined,
        owner?.launch,
      );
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
        const renderer = owner && (await rendererDiagnostics(page));
        await page.goto(api.url, { waitUntil: "domcontentloaded" });
        // Locator retries back off by hundreds of milliseconds. Sample on
        // each frame so the cold number reflects the populated UI.
        await page.waitForFunction(
          () => !!document.querySelector('[data-destination="Deck library"]'),
        );
        const initialJs = await page.evaluate(() =>
          performance
            .getEntriesByType("resource")
            .filter((entry) => entry.name.endsWith(".js"))
            .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0),
        );
        await renderer?.capture("startup");
        const phases: number[] = [];
        if (mode === "storm") {
          await page.exposeFunction("setRelayOnline", (online: boolean) => {
            phases.push(replies.length);
            network!.setOnline(online);
          });
        }
        const stop = frames && (await traceFrames(page));
        const result = await navigation(page, repetitions);
        if (stop) {
          const events = await stop();
          const budget = (times: number[]) => ({
            ...(times.length ? summary(times) : { n: 0 }),
            missing: repetitions - times.length,
            under16Ms: times.filter((ms) => ms < 16).length,
            under60Hz: times.filter((ms) => ms < 1000 / 60).length,
            under120Hz: times.filter((ms) => ms < 1000 / 120).length,
          });
          for (const destination of ["browser", "library"] as const) {
            const { clicks, dom, main, presentation } = frameSamples(events, destination);
            assert.equal(clicks, repetitions);
            console.log(
              JSON.stringify({
                mode,
                i,
                destination,
                clicks,
                dom: budget(dom),
                main: budget(main),
                presentation: budget(presentation),
              }),
            );
          }
        }
        await renderer?.capture("navigation");
        network?.check();
        loss?.check();
        if (mode === "storm") {
          // A healthy first read and one later failure cannot prove that
          // the client recovered each time. Check each interval separately.
          assert.equal(phases.length, 8);
          phases.forEach((start, index) => {
            const observed = replies.slice(start, phases[index + 1]);
            assert(observed.includes(index % 2 ? 200 : 400), JSON.stringify({ index, observed }));
          });
        }
        if (mode === "lost-reply" || mode === "packet-loss") {
          if (mode === "lost-reply") assert(replies.includes(400), JSON.stringify(replies));
          assert(replies.includes(200), JSON.stringify(replies));
          const status = await engine.call("orbitLocalStatus", {});
          assert.equal(status?.cursor, 1);
          assert.equal(status.pending, 0);
        }
        const grids = requests.browseCardGrid;
        const samples = await search(page);
        searches.push(...samples);
        // Searches use a different result set but the same sidebar. No
        // writes occur in this fixture, so extra reads indicate lost reuse.
        assert.equal(grids, 1);
        if (mode === "local") {
          assert.equal(requests.library, 1);
          assert.equal(requests.browseCardGrid, grids + samples.length);
          // One overview and one full report, regardless of tab switches.
          assert.equal(requests.statistics, 2);
        }
        assert.equal(requests.browserSidebarCatalog, 1);
        if (process.env.ORBIT_NAV_FINDER === "1") {
          const finder = await page.evaluate(async () => {
            const start = performance.now();
            document.querySelector<HTMLButtonElement>('button[aria-keyshortcuts$="+K"]')!.click();
            const frame = () =>
              new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
            while (performance.now() - start < 5000) {
              await frame();
              if (
                document.activeElement?.matches("[cmdk-input]") &&
                document.querySelector("[cmdk-item]")
              ) {
                await frame();
                return performance.now() - start;
              }
            }
            throw Error("Workspace finder did not receive focus");
          });
          console.log({ finder });
          const field = page.locator("[cmdk-input]");
          await field.fill("Default");
          await page.locator('[cmdk-item][data-value^="deck-"]').first().waitFor();
          await page.keyboard.press("Escape");
          await field.waitFor({ state: "hidden" });
          assert.equal(requests.setNotesMarked, undefined);
        }
        assert.deepEqual(errors, []);
        if (mode === "healthy") assert(replies.includes(200), JSON.stringify(replies));
        if (mode === "offline")
          assert(replies.includes(400) && !replies.includes(200), JSON.stringify(replies));
        assert.equal(!!requests.orbitSyncStep, mode !== "local");
        if (mode === "stalled") {
          assert(requests.orbitMediaStep > 0);
          assert.deepEqual(replies, []);
        }
        if (renderer && owner) {
          await renderer.capture("search");
          console.log(
            JSON.stringify({
              mode,
              i,
              owner: owner.report(summary),
              renderer: await renderer.report(summary),
            }),
          );
        }
        runs.push(result);
        console.log(
          JSON.stringify({
            mode,
            i,
            initialJs,
            cold: result.cold,
            firstBrowser: result.firstBrowser,
            firstReturn: result.firstReturn,
            stats: result.stats,
            grids,
            replies: replies.length,
            failed: replies.filter((status) => status === 400).length,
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
    console.log(
      JSON.stringify({
        mode,
        search: summary(searches),
        browser: summary(runs.flatMap((r) => r.browser)),
        library: summary(runs.flatMap((r) => r.decks)),
        paced: process.env.ORBIT_NAV_PACED === "1",
        settled: process.env.ORBIT_NAV_SETTLED === "1",
        trace: process.env.ORBIT_NAV_TRACE === "1",
        steps: process.env.ORBIT_NAV_TRACE === "1" && process.env.ORBIT_NAV_STEPS === "1",
      }),
    );
  });
}
