import assert from "node:assert/strict";
import { cpSync, existsSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { manage, verifier } from "../pairing/grants.ts";
import { snapshot } from "../snapshot.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { publishOriginal } from "./snapshot-fixture.ts";
import { run } from "./relay-command.ts";
import { signal, step } from "./deck-fixture.ts";

test("offline grades, competing answers and lost acknowledgements cross a signed retention floor", async (t) => {
  const group = fixture(t);
  const { relay, mac, phone, config, configFor, owner, connect, cleanup } = group;
  const server = await group.startRelay();
  config.url = server.url;
  const { root, objects } = await publishOriginal(group);
  const writer = connect(mac),
    offline = connect(phone);
  writer.db.invoke("RenameDeck", { deckId: 1, newName: "Planets" });
  grade(writer.db, "easy");
  assert.equal((await writer.exchange(signal())).head, 2);
  grade(offline.db, "good");
  grade(offline.db, "easy");
  const queue = offline.pending();
  const prefix = await snapshot(root, objects);
  assert(prefix.retention);
  const proof = join(root, "receipt");
  writeFileSync(proof, prefix.retention);
  const backup = join(root, "backup");
  const fresh = join(root, "fresh");
  const restore = (path: string, dir: string) =>
    run("--restore-packed", path, dir, "--retain-from", proof);
  const incomplete = join(root, "incomplete");
  await run("--backup", relay, incomplete);
  await assert.rejects(restore(incomplete, join(root, "noobjects")), /Incomplete snapshot/);
  assert(!existsSync(join(root, "noobjects", "access.sqlite")));
  cpSync(objects, join(relay, "objects"), { recursive: true });
  await run("--backup", relay, backup);
  await server.close();
  writeFileSync(proof, prefix.retention.replace("retention/v1", "retention/v2"));
  await assert.rejects(restore(backup, join(root, "tampered")), /Invalid owner signature/);
  writeFileSync(proof, prefix.retention);
  assert.match((await restore(backup, fresh)).stdout, /through verified snapshot at 2/);
  const archive = (() => {
    using db = new DatabaseSync(join(fresh, "stream.sqlite"), { readOnly: true });
    assert.equal(db.prepare("SELECT SUM(length(payload)) AS size FROM changes").get()?.size, 0);
    return String(db.prepare("SELECT block FROM archive_index LIMIT 1").get()?.block);
  })();
  await startRelay(cleanup, fresh, Number(new URL(config.url).port));
  for (const profile of [mac, phone])
    await manage(owner, { action: "resume", id: verifier(configFor(profile).token).slice(0, 16) });
  assert.deepEqual(offline.pending(), queue);
  // The original Mac submits its exact pair of packets again. Both IDs
  // belong to the archived prefix. A changed retry must still be refused.
  const retry = writer.pending().packets[0];
  const changed = {
    ...retry,
    body: retry.body.slice(0, -2) + (retry.body.endsWith("00") ? "ff" : "00"),
  };
  const response = await fetch(config.url, {
    method: "POST",
    headers: { Authorization: "Bearer " + config.token, "Content-Type": "application/json" },
    body: JSON.stringify({ protocol: 6, cursor: 0, packets: [changed], wait: false }),
  });
  assert.equal(response.status, 409);
  for (const peer of [writer, offline, writer]) await step(peer);
  for (const peer of [writer, offline]) {
    assert.deepEqual(peer.status(), { cursor: 4, pending: 0, conflicts: 1 });
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog ORDER BY cid"), [[4], [4]]);
    assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [["Planets"]]);
    assert.equal(peer.inspect(null).entries[0].id, queue.packets[0].id);
  }
  const again = join(root, "again");
  await run("--backup", fresh, again);
  await run("--restore-packed", again, join(root, "repacked"));
  await assert.rejects(restore(again, join(root, "regression")));
  renameSync(join(fresh, "objects", archive), join(root, "missing"));
  await assert.rejects(run("--backup", fresh, join(root, "broken")));
});
