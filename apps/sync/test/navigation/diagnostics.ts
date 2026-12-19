// Opt-in diagnostics, kept out of timed baseline runs. Keep only command
// names, counts and timings. A worker round trip includes queueing and IPC.
import type { Page } from "playwright-core";
import type { ProfileSource } from "../../../../packages/collection/src/native/engine.ts";
import { startNodeProcess } from "../../../../packages/collection/src/native/process-channel.ts";

export function ownerDiagnostics() {
  const pending = new Map<number, { command: string; start: number }>();
  const timings = new Map<string, number[]>();
  const commits: string[] = [];
  function launch(source: ProfileSource) {
    const worker = startNodeProcess(source);
    worker.onMessage(({ id, committed }) => {
      if (id === undefined) return;
      const sample = pending.get(id);
      if (!sample) return;
      pending.delete(id);
      const times = timings.get(sample.command) ?? [];
      times.push(performance.now() - sample.start);
      timings.set(sample.command, times);
      if (committed) commits.push(sample.command);
    });
    return {
      ...worker,
      send(message: object) {
        if ("id" in message && typeof message.id === "number" && "command" in message) {
          pending.set(message.id, { command: String(message.command), start: performance.now() });
        }
        worker.send(message);
      },
    };
  }
  return {
    launch,
    report(summary: (values: number[]) => object) {
      const commands = Object.fromEntries(
        Array.from(timings, ([name, times]) => [name, summary(times)]),
      );
      return { commands, commits };
    },
  };
}

// Capture cumulative renderer work at phase boundaries. Force GC only at
// the end of the trial, after all click-to-frame samples have been taken.
export async function rendererDiagnostics(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  // Page events cover out-of-process preview frames too. Keep counts
  // and transfer sizes only. Never log the profile URL or card media.
  const runtime = { responses: 0, zeroBody: 0, bodyBytes: 0 };
  const assets = new Set([
    "/bridge.js",
    "/playback.js",
    "/scheduling.js",
    "/study-face.css",
    "/study-face.js",
    "/_anki/css/reviewer.css",
    "/_anki/js/reviewer.js",
  ]);
  page.on("requestfinished", async (request) => {
    if (!assets.has(new URL(request.url()).pathname)) return;
    const sizes = await request.sizes().catch(() => undefined);
    if (!sizes) return;
    runtime.responses++;
    if (sizes.responseBodySize <= 0) runtime.zeroBody++;
    else runtime.bodyBytes += sizes.responseBodySize;
  });
  await page.addInitScript(() => {
    if (window.top !== window) return;
    const tasks: number[] = [];
    new PerformanceObserver((entries) => {
      for (const entry of entries.getEntries()) tasks.push(entry.duration);
    }).observe({ type: "longtask", buffered: true });
    // A long trial exceeds Chrome's default resource timing buffer.
    const totals = { tasks, apiBytes: 0 };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name.endsWith("/api"))
          totals.apiBytes += (entry as PerformanceResourceTiming).decodedBodySize;
      }
    }).observe({ type: "resource", buffered: true });
    Object.assign(window, { orbitMetrics: totals });
  });
  const phases: Record<string, object> = {};
  async function snapshot() {
    const { metrics } = await cdp.send("Performance.getMetrics");
    const read = (key: string) => metrics.find(({ name }) => name === key)?.value ?? 0;
    const ms = (key: string) => read(key) * 1000;
    return {
      scriptMs: ms("ScriptDuration"),
      layoutMs: ms("LayoutDuration"),
      styleMs: ms("RecalcStyleDuration"),
      taskMs: ms("TaskDuration"),
      layouts: read("LayoutCount"),
      styleRecalculations: read("RecalcStyleCount"),
      heapBytes: read("JSHeapUsedSize"),
      nodes: read("Nodes"),
      listeners: read("JSEventListeners"),
      documents: read("Documents"),
    };
  }
  async function capture(phase: string) {
    phases[phase] = await snapshot();
  }

  // Sample between clicks only in a separate diagnostic run. The Playwright
  // bridge allows background work to settle and changes frame cadence.
  type Snapshot = Awaited<ReturnType<typeof snapshot>>;
  let before: Snapshot | undefined;
  const visits = new Map<string, Record<string, number[]>>();
  if (process.env.ORBIT_NAV_STEPS === "1") {
    await page.exposeFunction(
      "orbitNavigationStep",
      async (route?: string, hitTestMs?: number, populated?: boolean) => {
        const after = await snapshot();
        if (route && before) {
          const samples = visits.get(route) ?? {};
          for (const key of [
            "scriptMs",
            "layoutMs",
            "styleMs",
            "taskMs",
            "layouts",
            "styleRecalculations",
          ] as const)
            (samples[key] ??= []).push(after[key] - before[key]);
          if (hitTestMs !== undefined) (samples.hitTestMs ??= []).push(hitTestMs);
          (samples.populated ??= []).push(Number(populated));
          visits.set(route, samples);
        }
        before = after;
      },
    );
  }
  return {
    capture,
    async report(summary: (values: number[]) => object) {
      const resources = await page.evaluate(() => {
        const { tasks, apiBytes } = (
          window as typeof window & {
            orbitMetrics: { tasks: number[]; apiBytes: number };
          }
        ).orbitMetrics;
        return {
          longTasks: tasks.length,
          longestMs: tasks.reduce((a, b) => Math.max(a, b), 0),
          blockingMs: tasks.reduce((sum, duration) => sum + duration - 50, 0),
          apiBytes,
        };
      });
      await cdp.send("HeapProfiler.collectGarbage");
      await capture("retained");
      const warm = Object.fromEntries(
        Array.from(visits, ([route, { populated, ...samples }]) => [
          route,
          {
            populated: populated.reduce((count, present) => count + present, 0),
            ...Object.fromEntries(
              Object.entries(samples).map(([key, values]) => [key, summary(values)]),
            ),
          },
        ]),
      );
      return { phases, warm, runtime, ...resources };
    },
  };
}
