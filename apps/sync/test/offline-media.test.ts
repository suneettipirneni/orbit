import assert from "node:assert/strict";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { digest } from "../pairing/format.ts";
import { photo, seeded } from "./initial-media-fixture.ts";

async function replaceDuringPairing(t: TestContext) {
  const { pair, open, path, target, objects } = await seeded(t);
  await pair();
  const name = "background.bin";
  const receiver = open();
  await receiver.step(false);
  const journal = join(target, "orbit-media");
  const part = readdirSync(journal).find((file) => file.endsWith(".part"));
  assert(part);
  const prefix = join(journal, part);
  assert.equal(statSync(prefix).size, 1024 * 1024);

  // Save a different file under the same name before the original is
  // installed. Scanning queues the replacement without contacting the relay.
  const mine = Buffer.from("offline edit");
  writeFileSync(path(name), mine);
  assert.equal((await receiver.pending()).packets.length, 1);
  receiver.close();
  assert(existsSync(prefix), "local capture discarded the original download");

  return { open, path, objects, journal, name, mine, prefix };
}

test("an offline replacement keeps the downloaded prefix of the original through restart", async (t) => {
  const { open, path, objects, journal, name, mine, prefix } = await replaceDuringPairing(t);
  // Losing access to the first object must not prevent recovery. The
  // next two chunks and the small audio file are all we still need.
  const manifest = JSON.parse(readFileSync(join(journal, "seed.json"), "utf8"));
  const original = manifest.find((file: { name: string }) => file.name === name);
  unlinkSync(join(objects, original.chunks[0]));
  const resumed = open();
  assert.equal((await resumed.step(false)).conflicts, 1);
  for (let i = 0; i < 3; i++) await resumed.step(false);
  assert.equal((await resumed.status()).seedRemaining, undefined);
  assert.deepEqual(readFileSync(path(name)), mine);
  assert.deepEqual(readFileSync(join(journal, digest(photo))), photo);
  assert(!existsSync(prefix));
  assert.deepEqual((await resumed.conflicts(null, name)).entries, [
    { cursor: 1, name, previous: digest(photo), incoming: digest(mine) },
  ]);
});

test("a redundant prefix is released only after the replacement commits", async (t) => {
  const { open, path, journal, name, mine, prefix } = await replaceDuringPairing(t);
  // Another filename can already have archived these exact bytes.
  const saved = join(journal, digest(photo));
  writeFileSync(saved, photo);
  function execute(sql: string) {
    using db = new DatabaseSync(join(journal, "state.sqlite"));
    db.exec(sql);
  }
  execute(`CREATE TRIGGER interrupt BEFORE UPDATE OF confirmed ON files
           BEGIN SELECT RAISE(ABORT, 'interrupted receipt'); END`);
  const resumed = open();
  await assert.rejects(resumed.step(false), /interrupted receipt/);
  assert.equal((await resumed.status()).cursor, 0);
  assert.equal(statSync(prefix).size, 1024 * 1024);
  execute("DROP TRIGGER interrupt");
  const page = await resumed.step(false);
  assert.equal(page.cursor, 1);
  assert.equal(page.seedRemaining, 1);
  assert(!existsSync(prefix));
  assert.deepEqual(readFileSync(path(name)), mine);
  assert.deepEqual(readFileSync(saved), photo);
});
