import assert from "node:assert/strict";
import test from "node:test";
import { publishExpoSnapshot } from "@orbit/sync-client/expo";

test("Expo retries a lost publication using the same staged profile and approved files", async () => {
  const id = "a".repeat(64);
  const plan = { ids: [id], manifest: id, generation: id, grants: [] };
  const events = [];
  let created = false;
  let digest = "../owner.json";
  const db = {
    orbitObjectsDirectory: "file:///sealed",
    enrollmentNonce: () => "nonce",
    stageOrbit: async (url) => {
      assert.equal(url, "https://example.com/v1/changes");
      return JSON.stringify(plan);
    },
    publishingOrbit: async (nonce) => {
      assert.equal(nonce, "nonce");
      events.push("pending");
    },
    finishOrbit: async () => {
      events.push("installed");
    },
  };
  const options = {
    reserve: async (nonce) => {
      assert.equal(nonce, "nonce");
      return {
        url: "https://example.com/v1/changes",
        created,
        async transfer(record, read, progress) {
          assert.deepEqual(record, plan);
          assert.deepEqual(await read(digest), new Uint8Array([1]));
          progress(1, 1);
        },
        async publish(record) {
          assert.deepEqual(record, plan);
          if (!created) {
            created = true;
            throw Error("Dropped response");
          }
        },
      };
    },
    read: async (folder, name) => {
      assert.equal(folder, db.orbitObjectsDirectory);
      assert.equal(name, id);
      return new Uint8Array([1]);
    },
    progress: (event) => events.push(event),
  };
  await assert.rejects(publishExpoSnapshot(db, options), /Invalid snapshot object/);
  digest = id;
  const first = publishExpoSnapshot(db, options);
  await assert.rejects(publishExpoSnapshot(db, options), /already in progress/);
  await assert.rejects(first, /Dropped response/);
  await publishExpoSnapshot(db, options);
  assert.deepEqual(events, [
    "preparing",
    "preparing",
    { done: 1, total: 1 },
    "pending",
    "publishing",
    "preparing",
    "pending",
    "publishing",
    "installed",
  ]);
});
