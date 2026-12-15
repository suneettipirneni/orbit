// Measure a real author's edit through the other client's rendered
// library. Both timestamps come from this process's monotonic clock.
// Playwright's return trip slightly overestimates the visible delay.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "playwright-core";
import { createSyncClient } from "../../packages/sync-client/src/index.ts";
import { startWorkspaceEngine } from "../../packages/collection/src/native/engine.ts";
import { listen } from "../api/src/server.ts";
import { workload } from "./test/peer-edits.ts";
import { fixture } from "./test/fixture.ts";
import { visibleUpdate, seedLibrary } from "./test/peer-library.ts";
import { delayRelay } from "./test/relay-latency.ts";

const mode = process.env.ORBIT_PEER_MODE ?? "grade";
const count = Number(process.env.ORBIT_PEER_SAMPLES ?? 500);
assert(Number.isInteger(count) && count > 0 && count <= 20000);
function stats(samples: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b);
  const at = (p: number) => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(2));
  return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}

test("native " + mode + " to visible peer update over a 50 ms round trip", async (t) => {
  const { mac, phone, cleanup, config, configFor, startRelay, connect } = fixture(t);
  seedLibrary(mac, phone);
  const network = await delayRelay((await startRelay()).url, 50);
  cleanup.push(network.close);
  config.url = network.url;
  writeFileSync(join(phone, "orbit-sync.json"), JSON.stringify(configFor(phone)));
  const writer = connect(mac);
  const client = createSyncClient();
  client.connect(writer);
  cleanup.push(() => client.dispose());
  const reader = startWorkspaceEngine({
    databasePath: join(phone, "collection.anki2"),
    profile: "Reader",
  });
  cleanup.push(async () => {
    reader.close();
    await reader.closed;
  });
  const api = await listen(reader.call, false);
  cleanup.push(() => api.close());
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  cleanup.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  const errors: string[] = [];
  const reads: Record<string, number> = {};
  page.on("pageerror", (err) => errors.push(err.message));
  page.on("request", (req) => {
    if (!req.url().endsWith("/api")) return;
    const command: string = req.postDataJSON().command;
    reads[command] = (reads[command] ?? 0) + 1;
  });
  await page.goto(api.url);
  await visibleUpdate(page, 0);
  const workloadCase = workload(mode, writer.db, count);
  const saves: number[] = [],
    visible: number[] = [];
  for (let i = 0; i < count; i++) {
    const edit = workloadCase.prepare(i);
    // Return from the synchronous native call means SQLite committed.
    // Include the client's normal wake, upload, ordered replay, library
    // query and React render. Never drive a sync step from this loop.
    let committed = 0;
    await client.mutate(() => {
      const start = performance.now();
      edit.save();
      committed = performance.now();
      saves.push(committed - start);
    }, undefined);
    try {
      await visibleUpdate(page, edit.expected);
    } catch (error) {
      console.log({
        reads,
        errors,
        writer: writer.status(),
        client: client.getSnapshot(),
        reader: await reader.call("orbitLocalStatus", {}),
        count: (await reader.call("library", {})).reviewed,
      });
      throw error;
    }
    visible.push(performance.now() - committed);
    // Start the next edit with both outboxes empty. Exclude the wait
    // for the author's own echo from the reader's paint measurement.
    const deadline = performance.now() + 5000;
    while (writer.status().pending && performance.now() < deadline) await sleep(5);
    const peer = await reader.call("orbitLocalStatus", {});
    for (const state of [writer.status(), peer]) {
      assert.equal(state?.cursor, i + 1);
      assert.equal(state.pending, 0);
      assert.equal(state.conflicts, 0);
    }
  }
  assert.deepEqual(errors, []);
  workloadCase.verify(phone);
  console.log(
    JSON.stringify({ mode, count, saveMs: stats(saves), visibleMs: stats(visible), reads }),
  );
});
