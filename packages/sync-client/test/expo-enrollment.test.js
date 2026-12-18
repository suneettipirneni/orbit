import assert from "node:assert/strict";
import test from "node:test";
import { publishExpoSnapshot } from "@orbit/sync-client/expo";

test("Expo retries a lost publication using the same staged profile and approved files", async () => {
  const id = "a".repeat(64);
  const plan = { ids: [id], manifest: id, generation: id, grants: [] };
  const events = [];
  let created = false;
  let digest = "../owner.json";
  const ticket = "b".repeat(64);
  let marker;
  const db = {
    orbitEnrollmentDirectory: "file:///stage",
    stageOrbit: async (url, nonce, resume) => {
      assert.equal(resume, marker !== undefined);
      assert.equal(nonce, ticket);
      assert.equal(url, "https://example.com/v1/changes");
    },
    publishingOrbit: async (nonce) => {
      assert.equal(nonce, ticket);
      marker = nonce;
      events.push("pending");
    },
    finishOrbit: async () => {
      events.push("installed");
    },
  };
  const options = {
    reserve: async (nonce) => {
      assert.equal(nonce, ticket);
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
    uuid: () => {
      assert.equal(marker, undefined);
      return "BBBBBBBB-BBBB-BBBB-BBBB-BBBBBBBBBBBB";
    },
    file(folder, name, digest) {
      assert.equal(folder, db.orbitEnrollmentDirectory);
      if (name === "pending") return { exists: marker !== undefined, text: async () => marker };
      if (name === "plan") return { text: async () => JSON.stringify(plan) };
      assert.equal(name, "objects");
      assert.equal(digest, id);
      return { bytes: async () => new Uint8Array([1]) };
    },
    progress: (event) => events.push(event),
  };
  marker = "damaged";
  await assert.rejects(publishExpoSnapshot(db, options), /Invalid enrollment reservation/);
  marker = undefined;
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
    "publishing",
    "installed",
  ]);
});
