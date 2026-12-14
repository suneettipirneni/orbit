import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fixture } from "./fixture.ts";
import { publishSeed } from "../pairing/publish.ts";

// The test harness delivers only the private invite. The simulator must
// fetch the encrypted database and media through the real Rust relay.
const simulator = process.env.ORBIT_SYNC_SIMULATOR;
test(
  "a Mac edit reaches the iOS actor and its grade returns to the Mac",
  { skip: !simulator },
  async (t) => {
    const { mac, relay, config, startRelay, connect, cleanup } = fixture(t);
    config.url = (await startRelay()).url;
    writeFileSync(join(mac, "collection.media", "moon.png"), Buffer.alloc(1024 * 1024 + 42, 7));
    const invitation = await publishSeed(mac, relay, config);
    const peer = connect(mac);
    const nid = peer.db.query("SELECT min(id) FROM notes")[0][0];
    const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[0] = "From the Mac";
    peer.db.invoke("UpdateNotes", { notes: [note] });
    assert.equal((await peer.step(false, AbortSignal.timeout(5000))).cursor, 1);

    const route = "/" + randomUUID();
    let served = false;
    const seed = createServer((req, res) => {
      if (served || req.url !== route) {
        res.writeHead(404).end();
        return;
      }
      served = true;
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(invitation));
    });
    seed.listen(0, "127.0.0.1");
    await once(seed, "listening");
    cleanup.push(() => {
      seed.close();
      seed.closeAllConnections();
    });
    const address = seed.address();
    assert(address && typeof address === "object");
    const endpoint = "http://127.0.0.1:" + address.port + route;
    const { stdout } = await promisify(execFile)(
      "bash",
      ["apps/mobile/test-engine.sh", simulator!],
      {
        cwd: new URL("../../../", import.meta.url),
        env: { ...process.env, TEST_RUNNER_ORBIT_TEST_SEED: endpoint },
        maxBuffer: 16 * 1024 * 1024,
      },
    ).catch((error: { stdout?: string }) => {
      console.error(
        error.stdout
          ?.split("\n")
          .filter((line) => line.includes("error:") || line.includes("✘"))
          .join("\n"),
      );
      throw error;
    });
    console.log(
      stdout
        .split("\n")
        .filter((line) => line.includes("tests passed") || line.includes("TEST SUCCEEDED"))
        .join("\n"),
    );
    assert.ok(served, "Simulator did not fetch the disposable collection");
    const page = await peer.step(false, AbortSignal.timeout(5000));
    assert.equal(page.cursor, 2);
    assert.equal(page.conflicts, 0);
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  },
);
