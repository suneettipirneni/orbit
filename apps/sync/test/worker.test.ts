import assert from "node:assert/strict";
import test from "node:test";
import { fixture } from "./fixture.ts";
import { once } from "node:events";
import { join } from "node:path";

test(
  "a stuck upload never gates review or quit, and the worker resumes at its durable cursor",
  { timeout: 15000 },
  async (t) => {
    const { createServer } = await import("node:http");
    const { writeFileSync } = await import("node:fs");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { mac, config, configFor, startRelay, cleanup, phone } = fixture(t);
    const stalled = createServer(() => {});
    stalled.listen(0, "127.0.0.1");
    await once(stalled, "listening");
    const address = stalled.address();
    assert(address && typeof address === "object");
    config.url = "http://127.0.0.1:" + address.port + "/v1/changes";
    for (const directory of [mac, phone])
      writeFileSync(join(directory, "orbit-sync.json"), JSON.stringify(configFor(directory)));
    const start = (directory: string) => {
      const engine = startWorkspaceEngine({
        databasePath: join(directory, "collection.anki2"),
        profile: "Replica",
        automaticSync: true,
      });
      cleanup.push(() => engine.close());
      return engine;
    };
    cleanup.push(() => {
      stalled.closeAllConnections();
      stalled.close();
    });
    const polling = once(stalled, "request");
    const first = start(mac);
    await first.ready;
    // Waking a blocked idle poll returns local counters. It must not
    // fabricate a connection timestamp before the first real reply.
    const idle = first.call("orbitSyncStep", { wait: true });
    await polling;
    await first.call("native", { action: "sync" });
    assert.equal((await idle)?.interrupted, true);
    assert.equal((await first.call("syncActivity", {})).orbit?.lastSync, 0);
    const waiting = once(stalled, "request");
    const stuck = first.call("orbitSyncStep", { wait: false }).catch(() => null);
    await waiting;
    const mediaWaiting = once(stalled, "request");
    const transfer = first.call("orbitMediaStep", { wait: false }).catch(() => null);
    await mediaWaiting;
    const turn = await first.call("schedulerQueue", { deckId: 1 });
    assert(turn);
    const input = {
      turn: turn.turn,
      cardId: turn.cardId,
      deckId: 1,
      rating: 4 as const,
      elapsedMs: 80,
    };
    assert(await first.call("schedulerGrade", input));
    await assert.rejects(first.call("schedulerGrade", input));
    assert.equal((await first.call("syncActivity", {})).orbit?.pending, 1);
    await first.call("quitWorkspace", {});
    await first.closed;
    await Promise.all([stuck, transfer]);
    stalled.closeAllConnections();
    await new Promise<void>((resolve) => stalled.close(() => resolve()));
    await startRelay(address.port);
    const local = start(mac),
      remote = start(phone);
    await Promise.all([local.ready, remote.ready]);
    for (const client of [local, remote]) {
      await client.call("orbitSyncStep", { wait: false });
      const deadline = Date.now() + 6000;
      while ((await client.call("syncActivity", {})).orbit?.cursor !== 1) {
        assert(Date.now() < deadline, "worker did not replicate");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      const next = await client.call("schedulerQueue", { deckId: 1 });
      assert(next && next.cardId !== turn.cardId);
      await client.call("quitWorkspace", {});
      await client.closed;
    }
  },
);

test("the Mac and web scheduler asks for the next card's media while the current turn stays valid", async (t) => {
  const { writeFileSync, readFileSync } = await import("node:fs");
  const { startWorkspaceEngine } =
    await import("../../../packages/collection/src/native/engine.ts");
  const { openOrbitMedia } = await import("../../../packages/collection/src/native/orbit-media.ts");
  const { mac, phone, connect, config, configFor, startRelay, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  writeFileSync(join(phone, "orbit-sync.json"), JSON.stringify(configFor(phone)));
  const sender = connect(mac);
  const [[nid]] = sender.db.query("SELECT nid FROM cards ORDER BY due LIMIT 1 OFFSET 1");
  const note = sender.db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[0] = '<img src="next-card.svg">';
  sender.db.invoke("UpdateNotes", { notes: [note] });
  await sender.step(false, AbortSignal.timeout(5000));
  const media = openOrbitMedia(join(mac, "collection.media"), config);
  cleanup.push(() => media.close());
  writeFileSync(join(mac, "collection.media", "background.bin"), Buffer.alloc(500000, 54));
  for (let i = 0; i < 5; i++) await media.step(false);
  writeFileSync(join(mac, "collection.media", "next-card.svg"), "preview bytes");
  await media.step(false);

  const engine = startWorkspaceEngine({
    databasePath: join(phone, "collection.anki2"),
    profile: "Replica",
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  await engine.ready;
  await engine.call("orbitSyncStep", { wait: false });
  const first = await engine.call("schedulerQueue", { deckId: 1 });
  assert(first);
  const page = await engine.call("orbitMediaStep", { wait: false });
  assert(page?.changed && page.cursor === 1 && page.receiving === 1);
  assert.equal(
    readFileSync(join(phone, "collection.media", "next-card.svg"), "utf8"),
    "preview bytes",
  );
  const refreshed = await engine.call("schedulerQueue", { deckId: 1 });
  assert.equal(refreshed?.turn, first.turn);
  assert(
    await engine.call("schedulerGrade", {
      deckId: 1,
      turn: first.turn,
      cardId: first.cardId,
      rating: 4,
      elapsedMs: 3400,
    }),
  );
});

test("the owner rejects a stale grade before React reads the new template or preset", async (t) => {
  const { writeFileSync } = await import("node:fs");
  const { startWorkspaceEngine } =
    await import("../../../packages/collection/src/native/engine.ts");
  const { updateTemplates } =
    await import("../../../packages/anki-renderer/src/node/collection/notetypes.ts");
  const { presetCommands } =
    await import("../../../packages/collection/src/native/decks/presets.ts");
  const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
  config.url = (await startRelay()).url;
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const peer = connect(phone);
  const engine = startWorkspaceEngine({
    databasePath: join(mac, "collection.anki2"),
    profile: "Mac",
  });
  cleanup.push(async () => {
    engine.close();
    await engine.closed;
  });
  const sync = async () => {
    await peer.step(false, AbortSignal.timeout(5000));
    await engine.call("orbitSyncStep", { wait: false });
  };
  const target = { deckId: 1 };
  const open = await engine.call("schedulerQueue", target);
  assert(open);
  const css = (val: string) => {
    const { ntid } = peer.db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val });
    updateTemplates(peer.db, Number(ntid), { css: ".card { color: navy }" });
  };
  css("Cloze");
  await sync();
  assert.equal((await engine.call("schedulerQueue", target))?.turn, open.turn);
  const grade = (turn: string) =>
    engine.call("schedulerGrade", {
      ...target,
      turn,
      cardId: open.cardId,
      rating: 3,
      elapsedMs: 1100,
    });
  css("Basic");
  await sync();
  await assert.rejects(grade(open.turn), /changed/);
  const edited = await engine.call("schedulerQueue", target);
  assert(edited && edited.turn !== open.turn);
  const presets = presetCommands(peer.db);
  const view = presets.deckPresets(target);
  presets.saveDeckPreset({
    ticket: view.ticket,
    presetId: view.assigned,
    changes: { secondsToShowQuestion: 1.5 },
  });
  await sync();
  await assert.rejects(grade(edited.turn), /changed/);
  const fresh = await engine.call("schedulerQueue", target);
  assert(fresh && fresh.turn !== edited.turn);
  assert.equal(fresh.autoAdvance?.questionSeconds, 1.5);
  assert(await grade(fresh.turn));
});
