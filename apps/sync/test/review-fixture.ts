import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { openCollection } from "@orbit/anki-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import type { Commands } from "@orbit/contracts";
import { gradeReceipts } from "./grade-receipts.ts";
import { listen } from "../../api/src/server.ts";
import { installReviewImage, prepareCards, type ReviewLibrary } from "./review-library.ts";
import { modes, reviewNetwork, type Condition } from "./review-network.ts";
import { reviewStorage } from "./review-storage.ts";
import { reconnectClock } from "./review-reconnect.ts";
import { delayRelay } from "./relay-latency.ts";
import { fixture } from "./fixture.ts";
import { importDeck } from "./import-fixture.ts";
import { editBacklog, reviewBacklog } from "./backlog-fixture.ts";
import { lossyRelay } from "./lossy-relay.ts";

export type ReviewMode = Condition | "catch-up" | "grades";
export const conditions: readonly ReviewMode[] = modes.includes("packet-loss")
  ? modes
  : [...modes, "catch-up", "grades"];

export async function reviewFixture(
  t: TestContext,
  mode: ReviewMode,
  turns = 16,
  library?: ReviewLibrary,
  reconnect = false,
) {
  const { mac, phone, config, connect, startRelay, cleanup } = fixture(t);
  const local = mode === "local";
  const directory = local ? join(mac, "local") : mac;
  if (local) mkdirSync(directory);
  const databasePath = join(directory, "collection.anki2");
  const backlog = mode === "catch-up" || mode === "grades" ? 10000 : 0;
  const clock = reconnect && backlog ? reconnectClock(backlog) : undefined;
  if (library) copyFileSync(library.path, databasePath);
  let answers: Map<string, string>;
  {
    using db = openCollection(databasePath, { create: local && !library });
    if (library?.rich) installReviewImage(db.mediaDirectory);
    answers = prepareCards(db, mac, local, turns, library);
    if (mode === "grades") importDeck(db, mac, backlog, 1);
    if (library && !local) db.invoke("OrbitSync", { action: "enable", key: config.key });
  }
  let peer: ReturnType<typeof connect> | undefined;
  let checkBacklog: ReturnType<typeof reviewBacklog> | undefined;
  let pacing = true;
  let loss: ReturnType<typeof lossyRelay> | undefined;
  let network: Awaited<ReturnType<typeof reviewNetwork>> | undefined;
  if (!local) {
    const server = await startRelay();
    config.url = server.url;
    // The verification peer talks directly to the relay. Only the
    // reviewer goes through the simulated network.
    let url = server.url;
    if (library?.rich) installReviewImage(join(phone, "collection.media"));
    if (mode !== "stalled") copyFileSync(databasePath, join(phone, "collection.anki2"));
    if (mode === "stalled" || mode === "lost-reply" || mode === "storm") {
      network = await reviewNetwork(server.url, mode);
      url = network.url;
      cleanup.push(network.close);
    } else if (mode === "packet-loss") {
      loss = lossyRelay(server.url);
      url = loss.url;
      cleanup.push(loss.close);
    } else if (mode === "healthy" || clock) {
      const delayed = await delayRelay(server.url, 50, clock ? 20 : undefined);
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
  const baseline = mode === "offline" ? reviewStorage(databasePath) : undefined;
  const launch = () => startWorkspaceEngine({ databasePath, profile: "Review" });
  let engine = launch();
  // Start both clocks when the first answer is visible. The default
  // run paces pages to sustain overlap. Reconnect uses only the proxy.
  const gate = Promise.withResolvers<void>();
  function release() {
    clock?.start();
    gate.resolve();
  }
  cleanup.push(async () => {
    release();
    engine.close();
    await engine.closed;
  });
  const receipts = gradeReceipts(local);
  const api = await listen(async (command, input) => {
    if (command === "orbitSyncStep" && backlog && pacing) {
      await gate.promise;
      if (!clock) await sleep(120 * Math.max(1, turns / 16));
      const result = await engine.call(command, input);
      const page = result as Commands["orbitSyncStep"]["output"];
      if (page) clock?.applied(page.cursor);
      return result;
    }
    if (command !== "schedulerGrade") return engine.call(command, input);
    const sent = performance.now();
    const saved = await engine.call(command, input);
    // TypeScript cannot narrow the generic command's associated types.
    // Keep the casts here, inside the checked schedulerGrade branch.
    receipts.record({
      received: performance.now(),
      sent,
      grade: input as Commands["schedulerGrade"]["input"],
      saved: saved as Commands["schedulerGrade"]["output"],
    });
    return saved;
  }, false);
  cleanup.push(async () => {
    release();
    await api.close();
  });
  return {
    loss,
    get engine() {
      return engine;
    },
    async restartOwner() {
      // Keep the HTTP address stable, but throw away the process that
      // owned the scheduler, subscriptions and in-memory sync state.
      engine.close();
      await engine.closed;
      const saved = reviewStorage(databasePath);
      engine = launch();
      await engine.ready;
      return { baseline, saved };
    },
    restoreRelay: () => startRelay(Number(new URL(config.url).port)),
    cleanup,
    answers,
    receipts,
    library,
    api,
    release,
    clock,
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
