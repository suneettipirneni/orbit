import assert from "node:assert/strict";
import test from "node:test";
import { syncDiagnostics } from "../src/index.ts";

const device = {
  collection: { cursor: 8, pending: 2, oldestQueuedAt: 100, token: "private" },
  media: { cursor: 5, pending: 0, oldestQueuedAt: null, keys: ["voice.wav"] },
  savedFiles: { pending: 1, oldestQueuedAt: 125, path: "secret" },
};

test("redacted reports keep local backlog, remote lag and file jobs distinct", () => {
  const relay = { collection: { cursor: 11 }, media: { cursor: 4 }, url: "private" };
  assert.deepEqual(syncDiagnostics(device, relay, 200999), {
    collection: { cursor: 8, pending: 2, oldestAgeSeconds: 100, cursorLag: 3 },
    media: { cursor: 5, pending: 0, oldestAgeSeconds: null, cursorLag: -1 },
    savedFiles: { pending: 1, oldestAgeSeconds: 75 },
  });
});

test("offline, missing and implausible measurements never report a false zero", () => {
  const sample = syncDiagnostics({ ...device, media: null }, undefined, 99000);
  assert.equal(sample.media, null);
  assert.equal(sample.collection.cursorLag, null);
  assert.equal(sample.collection.oldestAgeSeconds, null);
  assert.equal(sample.savedFiles.oldestAgeSeconds, null);
  assert.throws(() => syncDiagnostics(device, { collection: { cursor: "secret" } }), {
    message: "Invalid sync measurement.",
  });
});
