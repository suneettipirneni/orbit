import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test(
  "the emitted sync client works in a plain browser module without React or Node",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const dir = mkdtempSync(join(tmpdir(), "orbit-client-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    // A clean output folder catches stale .js files hiding a missing export.
    // Serve the emitted graph directly so a bundler cannot fix broken paths.
    execFileSync(process.execPath, [
      createRequire(import.meta.url).resolve("typescript/bin/tsc"),
      "-p",
      fileURLToPath(new URL("../../../packages/sync-client/tsconfig.build.json", import.meta.url)),
      "--outDir",
      dir,
    ]);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/") return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
      if (!/^\/(?:[\w-]+\/)*[\w-]+\.js$/.test(path)) return route.abort();
      return route.fulfill({ path: join(dir, path.slice(1)), contentType: "text/javascript" });
    });
    await page.goto("https://orbit.test/");
    const result = await page.evaluate(async (url) => {
      const { createSyncClient } = (await import(
        url
      )) as typeof import("../../../packages/sync-client/src/index.ts");
      const client = createSyncClient();
      const deck = client.preload({ key: "deck/1", load: () => ({ title: "Science" }) });
      await deck.ready;
      const names: string[] = [];
      const unsub = deck.subscribe(() => names.push(deck.getSnapshot().title));
      const title = await client.mutate((name: string) => name.toUpperCase(), "Optics", {
        optimistic(name) {
          const settle = deck.optimistic(() => ({ title: name }));
          return (saved) => settle(saved === undefined ? undefined : () => ({ title: saved }));
        },
      });
      unsub();
      client.dispose();
      return { names, title, hasBuffer: "Buffer" in globalThis };
    }, "/index.js");
    assert.deepEqual(result, { names: ["Optics", "OPTICS"], title: "OPTICS", hasBuffer: false });
  },
);
