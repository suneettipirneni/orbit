import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { execFileSync, spawn } from "node:child_process";
import { chromium } from "playwright-core";
import { openAnkiCollection } from "@orbit/anki-renderer/node";
const dir = await mkdtemp(join(tmpdir(), "orbit-real-relaunch-"));
const marker = "--orbit-relaunch-check=" + dir.split("/").at(-1);
let browser, page;
// Attaching CDP before Electron creates its renderer can stall window discovery.
async function waitTarget(port) {
  for (let i = 0; i < 100; i++) {
    const targets = await (await fetch("http://127.0.0.1:" + port + "/json/list")).json();
    if (targets.some((target) => target.url.startsWith("http://127.0.0.1:"))) return;
    if (i === 99) throw Error("No workspace target: " + JSON.stringify(targets));
    await delay(100);
  }
}
function processes() {
  return execFileSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" })
    .split("\n")
    .flatMap((line) => {
      const m = /^\s*(\d+)\s+(.*)$/.exec(line);
      return m && m[2].includes(marker) && m[2].includes("/Orbit.app/Contents/MacOS/Orbit")
        ? [Number(m[1])]
        : [];
    });
}
try {
  for (const name of ["User 1", "Second"]) {
    const c = await openAnkiCollection(join(dir, name, "collection.anki2"), { create: true });
    await c.close();
  }
  const child = spawn(
    process.cwd() + "/apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit",
    ["--remote-debugging-port=0", marker],
    { env: { ...process.env, ORBIT_DATA_DIR: dir }, stdio: ["ignore", "inherit", "inherit"] },
  );
  let firstEndpoint;
  for (let i = 0; i < 100; i++) {
    try {
      firstEndpoint = (await readFile(join(dir, ".electron", "DevToolsActivePort"), "utf8")).split(
        "\n",
      )[0];
      if (firstEndpoint) break;
    } catch {}
    await delay(100);
  }
  assert.ok(firstEndpoint);
  await waitTarget(firstEndpoint);
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + firstEndpoint);
  const firstContext = browser.contexts()[0];
  page = firstContext.pages()[0] ?? (await firstContext.waitForEvent("page", { timeout: 20000 }));
  await page.getByRole("button", { name: "Deck library", exact: true }).waitFor();
  await rm(join(dir, ".electron", "DevToolsActivePort"), { force: true });
  const exited = once(child, "exit", { signal: AbortSignal.timeout(20000) });
  await page
    .evaluate(() => window.orbitProfiles.run({ action: "switch", name: "Second" }))
    .catch(() => {});
  assert.equal((await exited)[0], 0);
  await browser.close().catch(() => {});
  let endpoint;
  for (let i = 0; i < 100; i++) {
    try {
      endpoint = (await readFile(join(dir, ".electron", "DevToolsActivePort"), "utf8")).split(
        "\n",
      )[0];
      if (endpoint) break;
    } catch {}
    await delay(100);
  }
  assert.ok(endpoint, "relaunched app exposes a fresh debugging endpoint");
  await waitTarget(endpoint);
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + endpoint);
  const context = browser.contexts()[0];
  page = context.pages()[0] ?? (await context.waitForEvent("page", { timeout: 20000 }));
  await page.getByRole("button", { name: "Deck library", exact: true }).waitFor();
  const state = await page.evaluate(() => window.orbitProfiles.run({ action: "list" }));
  assert.equal(state.active, "Second");
  await page.evaluate(() => window.close()).catch(() => {});
  for (let i = 0; i < 100 && processes().length; i++) await delay(100);
  assert.deepEqual(processes(), [], "relaunched test app quits cleanly");
  console.log(
    "Actual Electron relaunch opened Second and quit cleanly; no relaunch stub was used.",
  );
} finally {
  await browser?.close().catch(() => {});
  for (const pid of processes())
    try {
      process.kill(pid, "SIGKILL");
    } catch {}
  await delay(500);
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
