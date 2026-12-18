import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createSyncClient } from "../src/index.ts";

const operationId = "a".repeat(24);
const pending = { operationId, state: "pending" };
const recorded = { operationId, state: "recorded", cursor: 9 };
const page = (cursor) => ({ cursor, pending: 0, more: false, conflicts: 0, changed: false });

test("a pending read cannot miss the receipt that commits before it returns", async (t) => {
  const slow = Promise.withResolvers();
  const arrived = Promise.withResolvers();
  let reads = 0;
  const client = createSyncClient({
    async uploadStatus(id) {
      assert.equal(id, operationId);
      return ++reads === 1 ? slow.promise : recorded;
    },
  });
  t.after(() => client.dispose());
  const receipt = client.whenUploaded(operationId, { signal: AbortSignal.timeout(3000) });
  client.subscribe(() => {
    if (client.getSnapshot().cursor === 10) arrived.resolve();
  });
  let cursor = 7;
  client.connect({
    async step() {
      cursor++;
      return { ...page(cursor), more: cursor < 10 };
    },
  });
  await arrived.promise;
  assert.equal(reads, 1);
  slow.resolve(pending);
  assert.deepEqual(await receipt, recorded);
  assert.equal(reads, 2);
});

test("a quiet upload wait leaves local grades and user pause alone", async (t) => {
  let reads = 0;
  let transfers = 0;
  const client = createSyncClient({
    paused: true,
    async uploadStatus() {
      return ++reads === 1 ? pending : recorded;
    },
  });
  t.after(() => client.dispose());
  client.connect({
    async step() {
      transfers++;
      return page(9);
    },
  });
  const receipt = client.whenUploaded(operationId, { signal: AbortSignal.timeout(3000) });
  await client.mutate(() => "another grade");
  await setImmediate();
  assert.equal(reads, 1);
  assert.equal(transfers, 0);
  client.setPaused(false);
  assert.deepEqual(await receipt, recorded);
  assert.equal(transfers, 1);
  client.disconnect();
  assert.deepEqual(await client.whenUploaded(operationId), recorded);
});

test("abort stops one wait, disposal releases the rest, and a late host cannot resurrect them", async () => {
  const read = Promise.withResolvers();
  const client = createSyncClient({ uploadStatus: () => read.promise });
  const controller = new AbortController();
  const stop = client.whenUploaded(operationId, { signal: controller.signal });
  const other = client.whenUploaded(operationId);
  controller.abort();
  await assert.rejects(stop, { name: "AbortError" });
  await assert.rejects(client.whenUploaded(operationId, { signal: controller.signal }), {
    name: "AbortError",
  });
  client.dispose();
  await assert.rejects(other, /closed/);
  read.resolve(recorded);
  await assert.rejects(client.whenUploaded(operationId), /closed/);
});

test("missing, unrelated and malformed receipts never count as delivery", async () => {
  const client = createSyncClient();
  await assert.rejects(client.whenUploaded(operationId), /does not provide/);
  client.dispose();
  for (const result of [
    null,
    { operationId, state: "unknown" },
    { ...recorded, operationId: "b".repeat(24) },
    { ...recorded, cursor: 0 },
    { ...recorded, cursor: 2 ** 53 },
    { ...recorded, state: "applied" },
  ]) {
    const client = createSyncClient({ uploadStatus: async () => result });
    await assert.rejects(client.whenUploaded("invalid"), /Invalid sync operation ID/);
    await assert.rejects(client.whenUploaded(operationId));
    client.dispose();
  }
});

test("a late journal failure cannot replace an aborted receipt wait", async () => {
  const read = Promise.withResolvers();
  const client = createSyncClient({ uploadStatus: () => read.promise });
  const controller = new AbortController();
  const waiting = client.whenUploaded(operationId, { signal: controller.signal });
  controller.abort();
  read.reject(Error("Owner closed"));
  await assert.rejects(waiting, { name: "AbortError" });
  await setImmediate();
  client.dispose();
});
