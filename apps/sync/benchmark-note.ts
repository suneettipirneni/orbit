// Run with node --test apps/sync/benchmark-note.ts after building the
// native engine and relay. Each condition owns its relay, credentials and
// two profiles. Only the closed, unpaired workload is shared across runs.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { fixture } from "./test/fixture.ts";
import { seed } from "./test/navigation/profile.ts";
import { drafts, verifySaved } from "./test/note-save/drafts.ts";
import { session } from "./test/note-save/session.ts";
import { lossyRelay } from "./test/lossy-relay.ts";
import { modes, reviewNetwork } from "./test/review-network.ts";

const batch = 500;

test("ordinary note saves survive network faults and process restarts", async (t) => {
  const source = seed(fixture(t).mac);
  const edits = drafts(source, 2 * batch);
  for (const mode of modes)
    await t.test(mode, async (t) => {
      const group = fixture(t);
      const { phone, config, connect } = group;
      const mac = join(group.mac, "author");
      mkdirSync(mac);
      const databasePath = join(mac, "collection.anki2");
      for (const folder of [mac, phone]) copyFileSync(source, join(folder, "collection.anki2"));
      const server = mode === "local" ? undefined : await group.startRelay();
      const network =
        mode === "stalled" || mode === "lost-reply" || mode === "storm"
          ? await reviewNetwork(server!.url, mode)
          : undefined;
      if (network) group.cleanup.push(network.close);
      const loss = server && mode === "packet-loss" ? lossyRelay(server.url) : undefined;
      if (loss) group.cleanup.push(loss.close);
      if (server) {
        using db = openCollection(databasePath);
        db.invoke("OrbitSync", { action: "enable", key: config.key });
        config.url = server.url;
        if (mode === "offline") await server.close();
        writeFileSync(
          join(mac, "orbit-sync.json"),
          JSON.stringify({ ...config, url: loss?.url ?? network?.url ?? server.url }),
          { mode: 0o600 },
        );
      }
      const times: number[] = [];
      for (let i = 0; i < edits.length; i += batch) {
        const { times: run, ...state } = await session(
          databasePath,
          mode,
          edits.slice(i, i + batch),
          network,
        );
        times.push(...run);
        console.log(JSON.stringify({ mode, launch: i / batch + 1, ...state }));
        using db = openCollection(databasePath);
        if (server) db.invoke("OrbitSync", { action: "enable", key: config.key });
        verifySaved(db, edits.slice(0, i + batch), !!server);
      }
      network?.check();
      loss?.check();
      if (server) {
        // Restore the direct link. Replaying a lost response must not add a
        // second operation. Check the peer's fields and exact log position.
        if (mode === "offline") config.url = (await group.startRelay()).url;
        for (const folder of [mac, phone]) {
          const peer = connect(folder);
          const signal = AbortSignal.timeout(30000);
          while (peer.status().cursor < edits.length) {
            const page = await peer.step(false, signal);
            if (!page.more && !page.pending) break;
          }
          assert.deepEqual(peer.status(), { cursor: edits.length, pending: 0, conflicts: 0 });
          verifySaved(peer.db, edits, folder === mac);
        }
      }
      const sorted = times.sort((a, b) => a - b);
      const at = (p: number) => +sorted[Math.ceil(p * sorted.length) - 1].toFixed(3);
      console.log(
        JSON.stringify({
          mode,
          n: sorted.length,
          unit: "ms",
          p50: at(0.5),
          p95: at(0.95),
          p99: at(0.99),
          max: at(1),
        }),
      );
    });
});
