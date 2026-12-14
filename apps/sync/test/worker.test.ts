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
    const { mac, config, startRelay, cleanup, phone } = fixture(t);
    const stalled = createServer(() => {});
    stalled.listen(0, "127.0.0.1");
    await once(stalled, "listening");
    const address = stalled.address();
    assert(address && typeof address === "object");
    config.url = "http://127.0.0.1:" + address.port + "/v1/changes";
    for (const directory of [mac, phone])
      writeFileSync(join(directory, "orbit-sync.json"), JSON.stringify(config));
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
    const waiting = once(stalled, "request");
    const first = start(mac);
    await first.ready;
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
