// Each process owns one disposable native collection. Only the scheduling
// columns participate. This is a query benchmark, not a simulated FSRS grade.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection } from "../../anki-core/src/index.ts";
import { createSyncClient, defineTable } from "../src/index.ts";

const [mode, size = "100000", iterations = "200"] = process.argv.slice(2);
const total = Number(size);
const samples = Number(iterations);
assert(["table", "sql", "rows", "delta", "d2", "seeded"].includes(mode));
assert(
  Number.isSafeInteger(total) && total >= 1000 && Number.isSafeInteger(samples) && samples > 0,
);
const incremental = mode !== "sql" && mode !== "table";
const directory = mkdtempSync(join(tmpdir(), "orbit-query-"));
try {
  using db = openCollection(join(directory, "collection.anki2"), { create: true });
  db.query(
    `WITH RECURSIVE ids(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM ids WHERE i < ?)
    INSERT INTO cards SELECT i,i,1+i%100,0,0,0,2,2,(i*37)%100+1,1,0,0,0,0,0,0,0,'' FROM ids`,
    [total],
  );
  db.invoke("OrbitSync", { action: "observeTables", rows: incremental });
  const read = () =>
    db
      .query("SELECT id,nid,ord,did,queue,due FROM cards")
      .map(([id, nid, ord, did, queue, due]) => ({ id, nid, ord, did, queue, due }));
  const count = () => db.query("SELECT count(*) FROM cards WHERE queue=2 AND due<=50")[0][0];
  const start = performance.now();
  let initial, update;
  if (mode === "d2" || mode === "seeded") {
    const { counter } = await import("./d2.mjs");
    const feed = counter();
    // After filtering and mapping, all matches are indistinguishable.
    // Seed the count with one weighted match when SQL already knows it.
    initial =
      mode === "seeded"
        ? feed([[{ queue: 2, due: 1 }, count()]])
        : feed(read().map((row) => [row, 1]));
    update = ({ rows }) =>
      feed(
        rows.cards.flatMap(({ before, after }) => [
          [before, -1],
          [after, 1],
        ]),
      );
  } else {
    let commit;
    const client = createSyncClient({
      subscribeTables(listener) {
        commit = listener;
        return () => {};
      },
    });
    const query = defineTable({
      name: "cards",
      primaryKey: "id",
      read,
      isRow: (row) =>
        ["id", "nid", "ord", "did", "queue", "due"].every((k) => Number.isSafeInteger(row[k])),
    })
      .where("queue", "=", 2)
      .where("due", "<=", 50);
    // Count-only control. This deliberately specialized reducer measures
    // how much work a general dataflow graph adds for a single predicate.
    const matches = (row) => Number(row.queue === 2 && row.due <= 50);
    const aggregate = {
      key: "count",
      dependencies: ["cards"],
      load: count,
      projectRows(base, _tables, batch) {
        return batch.cards?.reduce(
          (n, { before, after }) => n - matches(before) + matches(after),
          base,
        );
      },
    };
    const countOnly = mode === "sql" || mode === "delta";
    const page = client.preload(countOnly ? aggregate : query);
    await page.ready;
    const result = () => (countOnly ? page.getSnapshot() : page.getSnapshot().length);
    initial = result();
    update = async ({ tables, rows }) => {
      commit(tables, incremental ? rows : undefined);
      // Snapshot reads resolve asynchronously. Wait for the resource's
      // own in-flight reload without triggering a second read.
      if (page.loading) await page.refresh();
      return result();
    };
  }
  const cold = performance.now() - start;
  assert.equal(initial, count());
  const timings = [];
  const commits = [];
  for (let i = 0; i < samples + 20; i++) {
    const id = 1 + ((i * 7919) % total);
    const begin = performance.now();
    // Every edit moves exactly one card across the predicate boundary.
    db.query("UPDATE cards SET due=101-due WHERE id=?", [id]);
    const batch = db.invoke("OrbitSync", { action: "takeTableChanges" });
    const saved = performance.now();
    const actual = await update(batch);
    const end = performance.now();
    // Independent SQL oracle outside the timer, including warm-up edits.
    assert.equal(actual, count(), mode + " edit " + i);
    if (i >= 20) {
      timings.push(end - begin);
      commits.push(saved - begin);
    }
  }
  const pct = (times, p) =>
    +times.sort((a, b) => a - b)[Math.ceil(times.length * p) - 1].toFixed(3);
  console.log(
    JSON.stringify({
      mode,
      total,
      samples,
      coldMs: +cold.toFixed(2),
      commitMedianMs: pct(commits, 0.5),
      medianMs: pct(timings, 0.5),
      p95Ms: pct(timings, 0.95),
      peakMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    }),
  );
} finally {
  rmSync(directory, { recursive: true, force: true });
}
