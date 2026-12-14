// Measure the work holding the collection actor on each side of a real
// transfer. Keep network waits and the final atomic apply out of the
// intermediate packet percentiles so a long last pause remains visible.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate as yieldToOwner } from "node:timers/promises";
import test from "node:test";
import { importFile } from "../../packages/collection/src/native/transfers/import-results.ts";
import type { replica } from "../../packages/collection/src/native/orbit-sync.ts";
import { fixture } from "./test/fixture.ts";

function summary(samples: number[]) {
  const final = samples.pop();
  assert(final !== undefined && samples.length);
  samples.sort((a, b) => a - b);
  return { p95: samples[Math.ceil(samples.length * 0.95) - 1], max: samples.at(-1), final };
}

function timeSlices(samples: number[]): NonNullable<Parameters<typeof replica>[2]> {
  return async (work) => {
    const start = performance.now();
    const result = work();
    samples.push(performance.now() - start);
    await yieldToOwner();
    return result;
  };
}

test("native owner time for a segmented 8,000-note import", async (t) => {
  const { mac, phone, config, connect, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  const senderSlices: number[] = [],
    receiverSlices: number[] = [];
  const sender = connect(mac, timeSlices(senderSlices)),
    receiver = connect(phone, timeSlices(receiverSlices));
  const input = join(mac, "notes.json");
  const notes = Array.from({ length: 8000 }, (_, i) => ({
    fields: ["Planet " + i, "Astronomy ".repeat(24)],
  }));
  writeFileSync(
    input,
    JSON.stringify({ default_deck: "Astronomy", default_notetype: "Basic", notes }),
  );
  const start = performance.now();
  importFile(sender.db, input);
  const importMs = performance.now() - start;
  assert.equal(sender.status().pending, 1);
  const [[size]] = sender.db.query("SELECT octet_length(body) FROM orbit_outbox");
  const sending: number[] = [],
    receiving: number[] = [];
  while (sender.status().pending) {
    const { changes } = await sender.exchange(AbortSignal.timeout(15000));
    assert.equal(changes.length, 1);
    const [entry] = changes;
    const before = performance.now();
    await sender.applyCooperatively(entry.cursor, entry);
    const acknowledged = performance.now();
    const result = await receiver.applyCooperatively(entry.cursor, entry);
    const end = performance.now();
    sending.push(acknowledged - before);
    receiving.push(end - acknowledged);
    if (entry.verdict === "staged") assert.equal(result.changed.length, 0);
    else assert.equal(entry.verdict, "accepted");
  }
  assert.deepEqual(sender.status(), receiver.status());
  assert.equal(receiver.status().conflicts, 0);
  assert.equal(
    receiver.db.query("SELECT count(*) FROM notes WHERE flds LIKE 'Planet %'")[0][0],
    notes.length,
  );
  console.log({
    unit: "ms",
    importMs,
    encodedBytes: size,
    parts: receiving.length,
    senderElapsed: summary(sending),
    receiverElapsed: summary(receiving),
    senderOwner: summary(senderSlices),
    receiverOwner: summary(receiverSlices),
  });
});
