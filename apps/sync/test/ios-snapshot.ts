// Two disposable relays share an enrollment but disagree about review 1.
// Both serve the same encrypted manifest. A phone that checks only the
// cursor or the file hash would happily install from the wrong relay.
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { approveExpiration } from "../authorize-expiration.ts";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { devices } from "../devices.ts";
import { run } from "./relay-command.ts";
import { snapshot } from "../snapshot.ts";
import { fixture, grade, startRelay } from "./fixture.ts";
import { publishOriginal } from "./snapshot-fixture.ts";

export async function iosSnapshot(t: TestContext) {
  const group = fixture(t);
  const { mac, phone, relay, config, connect, cleanup, phoneConfig } = group;
  const earlier = join(dirname(relay), "fork");
  cpSync(relay, earlier, { recursive: true });
  const fork = await startRelay(cleanup, earlier);
  config.url = fork.url;
  const offline = connect(phone);
  grade(offline.db, "good");
  await offline.step(false, AbortSignal.timeout(5000));
  assert.equal(offline.status().cursor, 1);
  const live = await group.startRelay();
  config.url = live.url;
  const { root, objects } = await publishOriginal(group);
  const writer = connect(mac);
  grade(writer.db, "easy");
  await writer.step(false, AbortSignal.timeout(5000));
  const prefix = await snapshot(root, objects);
  assert.equal(prefix.cursor, 1);
  cpSync(objects, join(relay, "objects"), { recursive: true });
  cpSync(join(relay, "objects"), join(earlier, "objects"), { recursive: true });
  // A second answer arrives after publication. The phone must apply it
  // exactly once and still be able to grade the last card offline.
  grade(writer.db, "easy");
  await writer.step(false, AbortSignal.timeout(5000));
  assert.equal(writer.status().cursor, 2);
  // The invitation starts at one but the active SQLite log now starts
  // after two. Resume through the archived answer, then send review three.
  const blocks = join(root, "next-objects");
  const throughTwo = await snapshot(root, blocks);
  assert(throughTwo.retention && throughTwo.cursor === 2);
  cpSync(blocks, join(relay, "objects"), { recursive: true });
  const receipt = join(root, "receipt");
  writeFileSync(receipt, throughTwo.retention);
  const backup = join(root, "backup");
  const fresh = join(root, "restored");
  await run("--backup", relay, backup);
  await live.close();
  await run("--restore-packed", backup, fresh, "--retain-from", receipt);
  const archived = await startRelay(cleanup, fresh, Number(new URL(config.url).port));
  await devices(root, "resume", group.owner.device);
  const file = join(root, "confirmed.orbit");
  await devices(root, "invite", file, prefix.manifest);
  const invite = JSON.parse(readFileSync(file, "utf8"));
  const replacement = join(root, "replacement.orbit");
  const proof = join(root, "expiration");
  await approveExpiration(root, receipt, proof);
  let expired = false;
  return {
    async rebuild() {
      // The phone has pulled review two and closed its profile. Expire
      // the prefix on a private restore before issuing the new invitation.
      const saved = join(root, "archived-backup"),
        next = join(root, "expired");
      await run("--backup", fresh, saved);
      await archived.close();
      await run("--restore-packed", saved, next, "--expire-through", proof);
      await startRelay(cleanup, next, Number(new URL(config.url).port));
      await devices(root, "resume", group.owner.device);
      await devices(root, "invite", replacement, throughTwo.manifest);
      expired = true;
      return JSON.parse(readFileSync(replacement, "utf8"));
    },
    invite,
    fork: { ...invite, version: 1, url: fork.url, token: phoneConfig.token },
    async verify() {
      assert(expired, "Phone must request recovery after the archived reviews disappear");
      await writer.step(false, AbortSignal.timeout(5000));
      assert.deepEqual(writer.status(), { cursor: 4, pending: 0, conflicts: 0 });
      assert.deepEqual(
        writer.db.query("SELECT count(*) FROM notes WHERE flds LIKE '%[sound:offline.wav]%'"),
        [[1]],
      );
      const media = openOrbitMedia(writer.db.mediaDirectory, config);
      try {
        for (let i = 0; i < 10; i++) if (!(await media.step(false)).more) break;
        assert.equal(
          readFileSync(join(writer.db.mediaDirectory, "offline.wav"), "utf8"),
          "offline recording",
        );
      } finally {
        await media.close();
      }
      assert.deepEqual(writer.db.query("SELECT ease FROM revlog ORDER BY id"), [[4], [4], [4]]);
    },
  };
}
