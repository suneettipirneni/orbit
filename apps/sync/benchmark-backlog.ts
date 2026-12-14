// Exercise two distinct bottlenecks. The returning author sends its queue
// and receives the server's decisions. A second copy only needs the deltas.
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createRelayAdapter } from "../../packages/sync-client/src/index.js";
import { studySeed, answer, reviewBacklog, editBacklog } from "./test/backlog-fixture.ts";
import { timeSlices } from "./test/owner-timing.ts";
import { fixture } from "./test/fixture.ts";

const readAhead = process.env.ORBIT_SYNC_SERIAL !== "1";
const baseline = process.env.ORBIT_SYNC_BASELINE === "1";
const hexOnly = baseline || process.env.ORBIT_SYNC_HEX === "1";
const reviews = process.env.ORBIT_SYNC_REVIEWS === "1";
const backlog = 10_000;
const rtt = 50;
const bytesPerMs = 20_000_000 / 8 / 1000;

function percentiles(times: number[]) {
  assert(times.length > 0);
  times.sort((a, b) => a - b);
  const at = (p: number) => times[Math.ceil(times.length * p) - 1];
  return { p95: at(0.95), p99: at(0.99), max: at(1) };
}

test("reconnect after 10,000 offline changes while grading", async (t) => {
  const { mac, phone, connect, config, configFor, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  if (reviews) studySeed(mac, phone, backlog);
  const authorSlices: number[] = [],
    readerSlices: number[] = [];
  const author = connect(mac, timeSlices(authorSlices));
  const reader = connect(phone, timeSlices(readerSlices));
  // Only disposable benchmark profiles may override the native checkpoint interval.
  if (process.env.ORBIT_SYNC_CHECKPOINT_PAGES !== undefined) {
    const interval = Number(process.env.ORBIT_SYNC_CHECKPOINT_PAGES);
    assert(
      Number.isInteger(interval) && interval >= 128 && interval <= 8192,
      "Use a checkpoint interval from 128 to 8192 pages.",
    );
    for (const peer of [author, reader]) peer.db.query("PRAGMA wal_autocheckpoint=" + interval);
  }
  const checkpointPages = author.db.query("PRAGMA wal_autocheckpoint")[0][0];
  const verify = (reviews ? reviewBacklog : editBacklog)(author.db, backlog);
  assert.equal(author.status().pending, backlog);

  async function reconnect(peer: typeof author) {
    // The two devices study distinct cards. Competing answers to the same
    // turn correctly become conflicts, which would measure a different case.
    const [[cardId]] = peer.db.query("SELECT id FROM cards ORDER BY id LIMIT 1 OFFSET ?", [
      peer === author ? 0 : 1,
    ]);
    let pages = 0,
      sent = 0,
      received = 0,
      first = 0;
    const relay = createRelayAdapter({
      ...configFor(peer === author ? mac : phone),
      readAhead,
      store: { ...peer, apply: peer.applyCooperatively },
      // Model latency in both directions and charge serialized bytes on
      // each leg, including JSON framing. No HTTP or crypto mocks.
      async fetch(input, init) {
        const upload = Buffer.byteLength(String(init?.body));
        sent += upload;
        await sleep(rtt / 2 + upload / bytesPerMs);
        const headers = new Headers(init?.headers);
        if (baseline) headers.delete("Orbit-Delta");
        if (hexOnly) headers.delete("Orbit-Accept-Packets");
        const response = await fetch(input, { ...init, headers });
        const data = await response.arrayBuffer();
        received += data.byteLength;
        await sleep(rtt / 2 + data.byteLength / bytesPerMs);
        return new Response(data, { status: response.status, headers: response.headers });
      },
    });
    const timings: number[] = [],
      waits: number[] = [],
      saves: number[] = [];
    const start = performance.now();
    let due = start + 100;
    function review() {
      waits.push(performance.now() - due);
      saves.push(answer(peer.db, cardId, Date.now()));
      timings.push(performance.now() - due);
      peer.db.invoke("Undo");
      due = performance.now() + 100;
    }
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      timer = setTimeout(() => {
        review();
        schedule();
      }, 100);
    }
    schedule();
    try {
      while (peer.status().cursor < backlog) {
        const page = await relay.step(false, AbortSignal.timeout(15000));
        assert(!page.accessDenied);
        assert.equal(page.conflicts, 0);
        if (++pages === 1) first = performance.now() - start;
        assert(pages < 1000);
      }
    } finally {
      clearTimeout(timer!);
    }
    const elapsed = performance.now() - start;
    verify(peer.db);
    const slices = peer === author ? authorSlices : readerSlices;
    return {
      pages,
      sent,
      received,
      first,
      elapsed,
      reviews: timings.length,
      owner: percentiles(slices),
      ownerOver4ms: slices.filter((ms) => ms > 4).length,
      ownerCalls: slices.length,
      grade: percentiles(timings),
      wait: percentiles(waits),
      save: percentiles(saves),
    };
  }
  console.log({
    baseline,
    hexOnly,
    readAhead,
    checkpointPages,
    backlog,
    workload: reviews ? "reviews" : "edits",
    unit: "ms",
    rtt,
    bytesPerMs,
    author: await reconnect(author),
    reader: await reconnect(reader),
  });
  // Drain the grades made during the timed intervals too. The combined
  // stream must converge, with no residual history from the undone answers.
  for (let round = 0; round < 20; round++) {
    for (const peer of [author, reader]) await peer.step(false, AbortSignal.timeout(5000));
    if (
      !author.status().pending &&
      !reader.status().pending &&
      author.status().cursor === reader.status().cursor
    )
      break;
  }
  assert.deepEqual(author.status(), reader.status());
  assert.equal(author.status().pending, 0);
  for (const peer of [author, reader]) {
    assert.equal(peer.status().conflicts, 0);
    assert.deepEqual(peer.db.query("SELECT count(*) FROM revlog"), [[reviews ? backlog : 0]]);
    verify(peer.db);
  }
  // Counts alone would miss a changed interval, a different answer time
  // or a duplicated daily contribution. Compare the final native state.
  for (const table of ["revlog", "cards", "decks", "notes", "orbit_versions"]) {
    const query = "SELECT * FROM " + table + " ORDER BY 1";
    assert.deepEqual(reader.db.query(query), author.db.query(query), table);
  }
});
