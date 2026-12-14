import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { once } from "node:events";
import { statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fixture } from "./fixture.ts";

for (const phase of ["offline", "uploaded"]) {
  test(
    "restart after abrupt termination preserves one grade and original receipt (" + phase + ")",
    async (t) => {
      const { config, startRelay, mac, phone, connect } = fixture(t);
      config.url = (await startRelay()).url;
      const writer = fork(
        new URL("./interrupted-writer.ts", import.meta.url),
        [mac, config.url, phase],
        { execArgv: [] },
      );
      const exit = once(writer, "exit");
      const ready = await Promise.race([
        once(writer, "message", { signal: AbortSignal.timeout(20000) }).then(
          ([receipt]) => receipt,
        ),
        exit.then(([code, signal]) => {
          throw Error("Writer exited before commit " + (signal ?? code));
        }),
      ]).finally(async () => {
        if (writer.exitCode === null && writer.signalCode === null) writer.kill("SIGKILL");
        await exit;
      });
      assert.equal(writer.signalCode, "SIGKILL");
      const wal = statSync(join(mac, "collection.anki2-wal"));
      assert(wal.size > 32);
      if (phase === "uploaded") assert(wal.size >= 3072 * 4096);
      const a = connect(mac),
        b = connect(phone);
      assert.deepEqual(a.status(), { cursor: ready.cursor, pending: 1, conflicts: 0 });
      assert.equal(a.pending().packets[0].id, ready.id);
      assert.deepEqual(a.db.query("SELECT ease FROM revlog"), [[3]]);
      const head = ready.cursor + 1;
      for (const peer of [a, b]) {
        for (let i = 0; i < 16 && peer.status().cursor < head; i++)
          await peer.step(false, AbortSignal.timeout(5000));
        assert.deepEqual(peer.status(), { cursor: head, pending: 0, conflicts: 0 });
        assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[3]]);
        assert.deepEqual(peer.db.query("SELECT sum(reps) FROM cards"), [[1]]);
        assert.deepEqual(
          peer.db.query("SELECT cursor FROM orbit_received WHERE id=?", [ready.id]),
          [[head]],
        );
      }
      for (const table of ["cards", "notes", "revlog", "decks"]) {
        const query = "SELECT * FROM " + table + " ORDER BY id";
        assert.deepEqual(a.db.query(query), b.db.query(query), table);
      }
    },
  );
}
