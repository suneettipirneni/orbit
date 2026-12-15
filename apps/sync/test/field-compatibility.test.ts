import assert from "node:assert/strict";
import test from "node:test";
import { checkReplicas, step } from "./deck-fixture.ts";
import { devices } from "./three-devices.ts";
import { openFixture, sealFixture } from "./packet-fixture.ts";

// Recreate the pre-layout format. A phone returning after a long
// absence may still have one of these in its durable queue. Its bytes
// must survive an upgrade, even when it cannot safely update a slot.
test("an older queued edit cannot assign its answer to a newly reordered field", async (t) => {
  const { a, b, c, key } = await devices(t);
  const [[nid, ntid]] = a.db.query("SELECT id,mid FROM notes ORDER BY id");
  const edit = (answer: string) => {
    const note = a.db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields = ["same", answer];
    a.db.invoke("UpdateNotes", { notes: [note] });
  };
  edit("same");
  await checkReplicas([a, b, c], 0);
  edit("old phone");
  const [packet] = a.pending().packets;
  const header = packet.body.slice(0, 48 + 58 + 56);
  const text = openFixture(key, packet, header);
  const legacyHeader =
    Buffer.from("Orbit/writes/v1\x00").toString("hex") + "00000001" + header.slice(-56);
  const legacy = sealFixture(key, legacyHeader, text.slice(text.indexOf("\n") + 1));

  const model = b.db.invoke<{ fields: unknown[] }>("GetNotetype", { ntid });
  model.fields.reverse();
  b.db.invoke("UpdateNotetype", model);
  await step(b);
  await step(c);
  c.apply(3, legacy);
  assert.equal(c.status().conflicts, 1);
  const [entry] = c.inspect(null).entries;
  assert.equal(entry.canRestore, false);
  assert.equal(entry.fields[0].retained, "old phone");
  assert.deepEqual(c.db.invoke<{ fields: string[] }>("GetNote", { nid }).fields, ["same", "same"]);
});

test("the reader verifies the layout operation, resource and encrypted marker before moving its cursor", async (t) => {
  const { a, b, key } = await devices(t);
  const [[nid]] = a.db.query("SELECT min(id) FROM notes");
  const note = a.db.invoke<{ fields: string[] }>("GetNote", { nid });
  note.fields[1] = "private answer";
  a.db.invoke("UpdateNotes", { notes: [note] });
  const [packet] = a.pending().packets;
  const header = packet.body.slice(0, 48 + 58 + 56);
  const text = openFixture(key, packet, header);
  assert(text.startsWith("L["));
  for (const name of ["Front", "Back", "private answer"])
    assert(!Buffer.from(packet.body, "hex").includes(name));
  const different = header[50] === "a" ? "b" : "a";
  for (const changed of [
    sealFixture(key, header.slice(0, 48) + "03" + header.slice(50), text),
    sealFixture(key, header.slice(0, 50) + different + header.slice(51), text),
    sealFixture(key, header, text.slice(text.indexOf("\n") + 1)),
    sealFixture(
      key,
      header.slice(0, 48) + header.slice(48, 82) + "f".repeat(24) + header.slice(106),
      text,
    ),
  ]) {
    assert.throws(() => b.apply(1, changed));
    assert.equal(b.status().cursor, 0);
  }
  await checkReplicas([a, b], 0);
});
