import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { openCollection } from "@orbit/anki-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { fixture } from "./fixture.ts";
import { importDeck } from "./import-fixture.ts";
import { editBacklog, reviewBacklog } from "./backlog-fixture.ts";

export async function reviewFixture(
  t: TestContext,
  mode: "local" | "offline" | "catch-up" | "grades",
) {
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
    for (let n = 2; n < 26; n++) add(["What is " + n + " squared?", String(n ** 2)]);
    for (const [fields] of db.query("SELECT flds FROM notes")) {
      const [question, answer] = String(fields).split("\x1f");
      answers.set(question, answer);
    }
    if (mode === "grades") importDeck(db, mac, backlog, 1);
  }
  if (!local) {
    const server = await startRelay();
    config.url = server.url;
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    if (backlog) {
      copyFileSync(databasePath, join(phone, "collection.anki2"));
      const peer = connect(phone);
      // The returning device studied a different deck two days ago.
      // Keep these answers outside today's count so the library proves
      // every new grade was saved exactly once during replay.
      if (mode === "grades") reviewBacklog(peer.db, backlog, Date.now() - 2 * 86400000);
      else editBacklog(peer.db, backlog);
      while (peer.status().pending) await peer.step(false, AbortSignal.timeout(8000));
    } else await server.close();
  }
  const engine = startWorkspaceEngine({ databasePath, profile: "Review" });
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
    if (command === "orbitSyncStep" && backlog) {
      await gate;
      await sleep(120);
    }
    return engine.call(command, input);
  }, false);
  cleanup.push(async () => {
    release();
    await api.close();
  });
  return { engine, cleanup, answers, api, release, backlog };
}
