import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import type { CoreCollection } from "@orbit/anki-core";
import { studyScheduler } from "../../../../packages/anki-renderer/src/node/study/index.ts";
import { fixture } from "../fixture.ts";

const directory = fileURLToPath(
  new URL("../../../../packages/anki-core/.cache/commit-probe/", import.meta.url),
);
const writer = fileURLToPath(new URL("./grade-writer.ts", import.meta.url));
const simulator = process.env.ORBIT_SYNC_SIMULATOR!;
const options = { encoding: "utf8", timeout: 30000 } as const;
type Host = "Node" | "Swift";
type Phase = "before" | "after";

// One executable per platform, one new process per attempt. Never send
// SIGKILL to the test runner, the user's app, or a process found by name.
// Only the instrumented writer itself can stop inside its own transaction.
function interrupt(host: Host, phase: Phase, folder: string) {
  const swift = ["simctl", "spawn", simulator, join(directory, "GradeWriter"), folder];
  const child =
    host === "Node"
      ? spawnSync(process.execPath, [writer, directory, folder], {
          ...options,
          env: { ...process.env, ORBIT_TEST_GRADE_STOP: phase },
        })
      : spawnSync("xcrun", swift, {
          ...options,
          env: { ...process.env, SIMCTL_CHILD_ORBIT_TEST_GRADE_STOP: phase },
        });
  if (child.error) throw child.error;
  const log = child.stderr + child.stdout;
  const turn = /orbit-turn:([\da-f-]{36}):(\d+)/i.exec(log);
  assert(turn, log);
  assert(log.includes("orbit-grade-stop:" + phase), log);
  // simctl reports the simulator process's termination through the
  // launcher. The Node writer is our direct child.
  if (host === "Node") assert.equal(child.signal, "SIGKILL", log);
  else {
    assert.notEqual(child.status, 0, log);
    const check = spawnSync("xcrun", [...swift, turn[1]], options);
    assert.equal(check.status, 0, check.stderr);
    assert.equal(check.stdout.trim(), phase === "before" ? "receipt:absent" : "receipt:saved");
  }
  return { commandId: turn[1].replaceAll("-", "").toLowerCase(), cardId: Number(turn[2]) };
}

function studyState(db: CoreCollection) {
  return ["cards", "decks", "notes", "revlog"].map((table) =>
    db.query("SELECT * FROM " + table + " ORDER BY id"),
  );
}

for (const host of ["Node", "Swift"] as const) {
  for (const phase of ["before", "after"] as const) {
    test(host + " restart immediately " + phase + " grade commit", async (t) => {
      const { mac, phone, connect, config, startRelay } = fixture(t);
      const folder = host === "Node" ? mac : phone;
      const { commandId, cardId } = interrupt(host, phase, folder);

      // The relay was absent until after the crash. The untouched seed
      // on the other device gives us the exact original card and deck
      // rows, including the scheduler's per-day counters.
      config.url = (await startRelay()).url;
      const local = connect(folder);
      const peer = connect(folder === mac ? phone : mac);
      const scheduler = studyScheduler(local.db);
      const receipt = scheduler.schedulerGradeResult({ commandId });
      assert.deepEqual(local.db.query("PRAGMA integrity_check"), [["ok"]]);
      if (phase === "before") {
        assert.equal(receipt, null);
        assert.deepEqual(studyState(local.db), studyState(peer.db));
        for (const table of [
          "orbit_grade_commands",
          "orbit_outbox",
          "orbit_proposals",
          "orbit_shadow",
        ])
          assert.deepEqual(local.db.query("SELECT * FROM " + table), [], table);
        assert.deepEqual(local.status(), { cursor: 0, pending: 0, conflicts: 0 });
      } else {
        assert(receipt);
        assert.equal(receipt.cardId, cardId);
        assert.equal(receipt.rating, 3);
        assert.equal(receipt.operationId, local.pending().packets[0].id);
        assert.deepEqual(local.status(), { cursor: 0, pending: 1, conflicts: 0 });
        assert.deepEqual(local.db.query("SELECT id,cid,ease FROM revlog"), [
          [receipt.id, cardId, 3],
        ]);
        assert.deepEqual(local.db.query("SELECT id,reps FROM cards WHERE reps>0"), [[cardId, 1]]);
        assert.equal(scheduler.schedulerLog({ entries: [receipt] }).canUndo, false);
      }
      const count = phase === "before" ? 0 : 1;
      for (const replica of [local, peer]) {
        await replica.step(false, AbortSignal.timeout(5000));
        assert.deepEqual(replica.status(), { cursor: count, pending: 0, conflicts: 0 });
        assert.deepEqual(replica.db.query("SELECT count(*) FROM revlog"), [[count]]);
      }
      assert.deepEqual(studyState(local.db), studyState(peer.db));
      assert.deepEqual(scheduler.schedulerGradeResult({ commandId }), receipt);
      assert.equal(studyScheduler(peer.db).schedulerGradeResult({ commandId }), null);
    });
  }
}
