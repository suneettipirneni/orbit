import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { openCollection } from "@orbit/anki-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { limitCommands } from "../../../packages/collection/src/native/decks/limits.ts";
import { reviewNetwork } from "./review-network.ts";
import { delayRelay } from "./relay-latency.ts";
import { fixture } from "./fixture.ts";
import { importDeck } from "./import-fixture.ts";
import { editBacklog, reviewBacklog } from "./backlog-fixture.ts";

export const conditions = [
  "local",
  "healthy",
  "stalled",
  "storm",
  "lost-reply",
  "offline",
  "catch-up",
  "grades",
] as const;
export type ReviewMode = (typeof conditions)[number];

export async function reviewFixture(t: TestContext, mode: ReviewMode, turns = 16) {
  const { mac, phone, config, connect, startRelay, cleanup } = fixture(t);
  const local = mode === "local";
  const directory = local ? join(mac, "local") : mac;
  if (local) mkdirSync(directory);
  const databasePath = join(directory, "collection.anki2");
  const backlog = mode === "catch-up" || mode === "grades" ? 10000 : 0;
  const answers = new Map<string, string>();
  {
    // Create the baseline from note fields only. A paired collection
    // always requires its credentials, even when the relay is stopped.
    using db = openCollection(databasePath, { create: local });
    const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    function add(fields: string[]) {
      const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = fields;
      db.invoke("AddNote", { note, deckId: "1" });
    }
    if (local) {
      using seed = openCollection(join(mac, "collection.anki2"));
      for (const [fields] of seed.query("SELECT flds FROM notes ORDER BY id"))
        add(String(fields).split("\x1f"));
    }
    // Keep another prompt beyond the final sample. Raising the limit
    // through the ordinary editor before pairing avoids testing a queue
    // that ends after Anki's default daily allowance.
    if (turns >= 20) {
      const limits = limitCommands(db);
      const { ticket, overrides } = limits.deckLimits({ deckId: 1 });
      limits.saveDeckLimits({
        ticket,
        overrides: { ...overrides, deckNew: turns + 1, deckReview: turns + 1 },
      });
    }
    for (let n = 2; n < Math.max(26, turns + 3); n++)
      add(["What is " + n + " squared?", String(n ** 2)]);
    for (const [fields] of db.query("SELECT flds FROM notes")) {
      const [question, answer] = String(fields).split("\x1f");
      answers.set(question, answer);
    }
    if (mode === "grades") importDeck(db, mac, backlog, 1);
  }
  let peer: ReturnType<typeof connect> | undefined;
  let checkBacklog: ReturnType<typeof reviewBacklog> | undefined;
  let pacing = true;
  let network: Awaited<ReturnType<typeof reviewNetwork>> | undefined;
  if (!local) {
    const server = await startRelay();
    config.url = server.url;
    // The verification peer talks directly to the relay. Only the
    // reviewer goes through the simulated network.
    let url = server.url;
    if (mode !== "stalled") copyFileSync(databasePath, join(phone, "collection.anki2"));
    if (mode === "stalled" || mode === "lost-reply" || mode === "storm") {
      network = await reviewNetwork(server.url, mode);
      url = network.url;
      cleanup.push(network.close);
    } else if (mode === "healthy") {
      const delayed = await delayRelay(server.url, 50);
      url = delayed.url;
      cleanup.push(delayed.close);
    }
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify({ ...config, url }));
    if (backlog) {
      peer = connect(phone);
      // The returning device studied a different deck two days ago.
      // Keep these answers outside today's count so the library proves
      // every new grade was saved exactly once during replay.
      checkBacklog =
        mode === "grades"
          ? reviewBacklog(peer.db, backlog, Date.now() - 2 * 86400000)
          : editBacklog(peer.db, backlog);
      while (peer.status().pending) await peer.step(false, AbortSignal.timeout(8000));
    } else if (mode === "offline") await server.close();
  }
  const launch = () => startWorkspaceEngine({ databasePath, profile: "Review" });
  let engine = launch();
  // Release incoming pages after the first answer. Pace them to keep
  // catch-up active throughout the measured keyboard interactions.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  cleanup.push(async () => {
    release();
    engine.close();
    await engine.closed;
  });
  const api = await listen(async (command, input) => {
    if (command === "orbitSyncStep" && backlog && pacing) {
      await gate;
      // Keep longer runs interleaved with replay. This delay is test
      // pacing only. The backlog benchmark measures real drain time.
      await sleep(120 * Math.max(1, turns / 16));
    }
    return engine.call(command, input);
  }, false);
  cleanup.push(async () => {
    release();
    await api.close();
  });
  return {
    get engine() {
      return engine;
    },
    async restartOwner() {
      // Keep the HTTP address stable, but throw away the process that
      // owned the scheduler, subscriptions and in-memory sync state.
      engine.close();
      await engine.closed;
      engine = launch();
      await engine.ready;
    },
    restoreRelay: () => startRelay(Number(new URL(config.url).port)),
    cleanup,
    answers,
    api,
    release,
    backlog,
    network,
    openPeer: () => (peer ??= connect(phone)),
    finishTiming() {
      // Let the normal browser subscription drain the remaining pages
      // without adding a synthetic delay to each request after study.
      pacing = false;
    },
    async reopenReviewer() {
      // The worker owns the live SQLite connection. Wait for its exit
      // before checking what the next app launch will actually recover.
      engine.close();
      await engine.closed;
      const reviewer = connect(mac);
      checkBacklog?.(reviewer.db);
      return reviewer;
    },
  };
}
