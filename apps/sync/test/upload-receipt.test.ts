import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { createSyncClient } from "../../../packages/sync-client/src/index.ts";
import { listen } from "../../api/src/server.ts";
import { fixture, grade } from "./fixture.ts";

// No overlapping sessions. If the first device closes before uploading,
// the second device can legitimately offer the same card. One person
// can therefore produce two honest grades for the same turn.
//
//   first    grade X offline --> quit           reopen --> send X
//   second                             study --> quit             reopen
//   relay                              [ Y? ]             [ X ]
for (const repeated of [false, true]) {
  test(`shutdown before upload preserves the exact receipt, second session ${repeated ? "reviews the card" : "only reads"}`, async (t) => {
    const { mac, phone, config, startRelay, cleanup, connect } = fixture(t);
    const relay = await startRelay();
    config.url = relay.url;
    await relay.close();
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const open = () => {
      const owner = startWorkspaceEngine({
        databasePath: join(mac, "collection.anki2"),
        profile: "Study",
      });
      cleanup.push(async () => {
        owner.close();
        await owner.closed;
      });
      return owner;
    };
    const first = open();
    const turn = await first.call("schedulerQueue", { deckId: 1 });
    assert(turn);
    const entry = await first.call("schedulerGrade", {
      turn: turn.turn,
      deckId: 1,
      cardId: turn.cardId,
      rating: 4,
      elapsedMs: 860,
    });
    assert(entry?.operationId);
    const { operationId } = entry;
    await assert.rejects(first.call("orbitSyncStep", { wait: false }));
    await first.call("quitWorkspace", {});
    assert.equal(await first.closed, 0);

    await startRelay(Number(new URL(config.url).port));
    const second = connect(phone);
    await second.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(second.db.query("SELECT id FROM revlog"), []);
    if (repeated) {
      grade(second.db, "good");
      await second.step(false, AbortSignal.timeout(5000));
    }
    second.db.close();

    const again = open();
    const api = await listen(again.call, false);
    cleanup.push(() => api.close());
    const url = new URL(api.url);
    const lookup = (operationId: string) =>
      fetch(url.origin + "/api", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + url.hash.slice(1),
        },
        body: JSON.stringify({ command: "orbitUploadStatus", input: { operationId } }),
      });
    assert.equal((await lookup("invalid")).status, 400);
    assert.deepEqual(await (await lookup(operationId)).json(), { state: "pending", operationId });
    const client = createSyncClient({
      async uploadStatus(id) {
        const response = await lookup(id);
        assert.equal(response.status, 200);
        return response.json();
      },
    });
    cleanup.push(() => client.dispose());
    await assert.rejects(client.whenUploaded("0".repeat(24)), /No record/);
    const receipt = client.whenUploaded(operationId, { signal: AbortSignal.timeout(5000) });
    client.connect({ step: (wait) => again.call("orbitSyncStep", { wait }) });
    const cursor = repeated ? 2 : 1;
    assert.deepEqual(await receipt, { operationId, state: "recorded", cursor });
    client.disconnect();
    assert.deepEqual(await client.whenUploaded(operationId), await receipt);
    assert.equal((await again.call("library", {})).reviewed, 1);
    const log = await again.call("schedulerLog", { entries: [entry] });
    assert.equal(log.entries.length, repeated ? 0 : 1);
    assert.equal(log.retainedAnswers ?? 0, repeated ? 1 : 0);
    await again.call("quitWorkspace", {});
    assert.equal(await again.closed, 0);

    const last = connect(phone);
    await last.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(last.status(), { cursor, pending: 0, conflicts: repeated ? 1 : 0 });
    assert.deepEqual(last.db.query("SELECT cid,ease FROM revlog"), [
      [turn.cardId, repeated ? 3 : 4],
    ]);
    if (repeated) assert.equal(last.inspect(null).entries[0].retained?.rating, 4);
  });
}

test("a lost upload response leaves the receipt pending until this device replays the echo", async (t) => {
  const { mac, config, startRelay, connect } = fixture(t);
  config.url = (await startRelay()).url;
  const author = connect(mac);
  grade(author.db, "easy");
  grade(author.db, "easy");
  const [first, second] = author.pending().packets;
  const page = await author.exchange(AbortSignal.timeout(5000));
  assert.equal(page.head, 2);
  author.db.close();

  // Both operations reached the server, but this device has observed
  // neither response. Replay one position at a time across restarts.
  const reopened = connect(mac);
  const queued = (operationId: string) => ({ operationId, state: "pending" });
  const recorded = (operationId: string, cursor: number) => ({
    operationId,
    state: "recorded",
    cursor,
  });
  assert.deepEqual(reopened.uploadStatus(first.id), queued(first.id));
  assert.deepEqual(reopened.uploadStatus(second.id), queued(second.id));
  reopened.apply(1, page.changes[0]);
  assert.deepEqual(reopened.uploadStatus(first.id), recorded(first.id, 1));
  assert.deepEqual(reopened.uploadStatus(second.id), queued(second.id));
  reopened.db.close();

  const last = connect(mac);
  await last.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(last.uploadStatus(first.id), recorded(first.id, 1));
  assert.deepEqual(last.uploadStatus(second.id), recorded(second.id, 2));
  assert.deepEqual(last.db.query("SELECT count(*) FROM revlog"), [[2]]);
});
