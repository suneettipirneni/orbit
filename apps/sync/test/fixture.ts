import { rendererCoverage } from "../../../scripts/coverage/renderer.ts";
import type { Browser, BrowserContext, BrowserContextOptions } from "playwright-core";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { type TestContext } from "node:test";
import { openCollection, type CoreCollection } from "@orbit/anki.js";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { setup } from "../setup.ts";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

type Cleanup = (() => void | Promise<void>)[];
export async function startRelay(
  cleanup: Cleanup,
  directory: string,
  port = 0,
  limits: {
    collection?: number;
    media?: number;
    accounts?: string;
    membershipKey?: string;
    blobs?: Record<string, string>;
  } = {},
) {
  const binary =
    process.env.ORBIT_SYNC_BINARY ??
    fileURLToPath(new URL("../target/debug/orbit-sync", import.meta.url));
  const server = spawn(binary, [directory], {
    // Host settings must never leak into an unrelated disposable test.
    env: {
      ...process.env,
      ORBIT_BLOB_URL: undefined,
      ...limits.blobs,
      ORBIT_MEMBERSHIP_KEY: limits.membershipKey,
      ORBIT_ACCOUNTS_DB: limits.accounts,
      ORBIT_BIND: "127.0.0.1:" + port,
      ORBIT_COLLECTION_MAX_BYTES: limits.collection?.toString(),
      ORBIT_MEDIA_MAX_BYTES: limits.media?.toString(),
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const close = async () => {
    if (server.exitCode !== null || server.signalCode) return;
    const end = once(server, "exit");
    // An instrumented relay needs graceful shutdown to flush its LLVM profile.
    server.kill(process.env.LLVM_PROFILE_FILE ? "SIGINT" : "SIGTERM");
    await end;
  };
  cleanup.push(close);
  const lines = createInterface({ input: server.stdout });
  const line = await Promise.race([
    once(lines, "line").then(([s]) => String(s)),
    once(server, "exit").then(() => {
      throw Error("Rust relay failed to start");
    }),
  ]);
  const match = /listening on 127.0.0.1:(\d+)/.exec(line);
  assert(match);
  return { close, url: "http://127.0.0.1:" + match[1] + "/v1/changes" };
}

// Register cleanup in acquisition order so the browser and database owners
// shut down before the relay and its temporary directory disappear.
export function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "orbit-replica-"));
  const cleanup: Cleanup = [];
  t.after(async () => {
    for (const close of cleanup.reverse()) await close();
    rmSync(root, { recursive: true, force: true });
  });
  const { mac, phone, config, relay, owner, phoneConfig } = setup(join(root, "sandbox"));
  // Tests bind an ephemeral port after enrollment. Share that URL while
  // retaining the separate credentials issued to each profile.
  const configFor = (dir: string) => (dir === phone ? { ...phoneConfig, url: config.url } : config);
  const connect = (
    dir: string,
    schedule?: Parameters<typeof replica>[2],
    token = configFor(dir).token,
  ) => {
    const db = openCollection(join(dir, "collection.anki2"));
    cleanup.push(() => db.close());
    return { db, ...replica(db, { ...configFor(dir), token }, schedule) };
  };
  return {
    relay,
    owner,
    phoneConfig,
    mac,
    phone,
    config,
    configFor,
    connect,
    cleanup,
    startRelay: (port?: number) => startRelay(cleanup, relay, port),
  };
}

export function grade(db: CoreCollection, rating: "good" | "easy", millisecondsTaken = 1200) {
  const { cards } = db.invoke<{
    cards: { card: { id: string }; states: { current: object; good: object; easy: object } }[];
  }>("GetQueuedCards", { fetchLimit: 1 });
  const { card, states } = cards[0];
  db.invoke("AnswerCard", {
    cardId: card.id,
    currentState: states.current,
    newState: states[rating],
    rating: rating.toUpperCase(),
    answeredAtMillis: String(Date.now()),
    millisecondsTaken,
  });
}

// Drive a specific card through learning steps while other cards are due.
export function answer(
  db: CoreCollection,
  cid: unknown,
  rating: "AGAIN" | "GOOD" | "EASY",
  at: number,
  ms: number,
) {
  const states = db.invoke<Record<string, object>>("GetSchedulingStates", { cid });
  db.invoke("AnswerCard", {
    cardId: cid,
    currentState: states.current,
    newState: states[rating.toLowerCase()],
    rating,
    answeredAtMillis: String(at),
    millisecondsTaken: ms,
  });
}

// Some tests return pages from nested helpers. Tie the profiler to the
// fixture lifetime so it finishes just before Playwright closes the page.
export async function openPage(
  cleanup: Cleanup,
  browser: Browser | BrowserContext,
  options?: BrowserContextOptions,
) {
  const page = await browser.newPage(options);
  const coverage = await rendererCoverage(page);
  if (coverage) cleanup.push(() => coverage[Symbol.asyncDispose]());
  return page;
}

export async function openWorkspacePage(
  cleanup: Cleanup,
  directory: string,
  profile: string,
  options?: BrowserContextOptions,
) {
  const { chromium } = await import("playwright-core");
  const { startWorkspaceEngine } =
    await import("../../../packages/collection/src/native/engine.ts");
  const { listen } = await import("../../api/src/server.ts");
  const engine = startWorkspaceEngine({
    databasePath: join(directory, "collection.anki2"),
    profile,
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  const api = await listen(engine.call, false);
  cleanup.push(() => api.close());
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  cleanup.push(() => browser.close());
  const page = await openPage(cleanup, browser, options);
  return { engine, api, page };
}
