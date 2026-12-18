import assert from "node:assert/strict";
import test from "node:test";
import { createExpoProfile } from "@orbit/sync-client/expo";
import { expoPauseStorage } from "../src/expo/profile.ts";

test("Expo binds receipts, scoped versions and commit listeners to one local profile", async () => {
  let disposed = false;
  const id = "a".repeat(24);
  const scope = "9223372036854775807";
  const decision = { id, version: "current", choice: "restore" };
  const receipt = { operationId: id, state: "recorded", cursor: 5 };
  const attachment = { cursor: 3, name: "image.png", digest: "b".repeat(64) };
  const page = { entries: [attachment], next: null };
  const signal = new AbortController().signal;
  const db = {
    addListener(event, listener) {
      assert.equal(event, "onTablesChanged");
      listener({ tables: ["notes"] });
      return {
        remove() {
          disposed = true;
        },
      };
    },
    async orbitJournal(payload) {
      const { action, ...args } = JSON.parse(payload);
      if (action === "uploadStatus") {
        assert.deepEqual(args, { operationId: id });
        return JSON.stringify(receipt);
      }
      if (action === "inspectConflicts") {
        assert.deepEqual(args, { before: null, cardId: scope });
        return JSON.stringify({ entries: [], total: 0, next: null });
      }
      assert.equal(action, "resolveConflict");
      assert.deepEqual(args, decision);
      return JSON.stringify({ changed: [], remaining: 0, pending: 1 });
    },
    async orbitMediaJournal(payload) {
      const { action, ...args } = JSON.parse(payload);
      if (action === "conflictPage") {
        if (!args.name) return "null";
        assert.deepEqual(args, { before: 4, name: attachment.name });
        return JSON.stringify(page);
      }
      assert.equal(action, "recoverConflict");
      assert.deepEqual(args, attachment);
      return JSON.stringify({ name: "copy.png" });
    },
    async exportMediaConflict(cursor, digest) {
      assert.equal(cursor, attachment.cursor);
      assert.equal(digest, attachment.digest);
      return "file:///copy.png";
    },
    async orbitPause(value) {
      return value === true;
    },
  };
  const { client, attachments } = createExpoProfile(db);
  assert.deepEqual(await client.whenUploaded(id), receipt);
  assert.equal((await client.conflicts.inspect(null, scope)).total, 0);
  assert.equal((await client.conflicts.resolve(decision)).remaining, 0);
  assert.deepEqual(await attachments.read(null, signal), { entries: [], next: null });
  assert.deepEqual(await attachments.read(4, signal, attachment.name), page);
  assert.equal(await attachments.copy(attachment), "copy.png");
  assert.equal(await attachments.export(3, attachment.digest), "file:///copy.png");
  const pause = expoPauseStorage(db);
  assert.equal(await pause.read(), false);
  await pause.write(true);
  await assert.rejects(
    expoPauseStorage({ ...db, orbitPause: () => null }).write(true),
    /preference/,
  );
  client.dispose();
  assert(disposed);
});
