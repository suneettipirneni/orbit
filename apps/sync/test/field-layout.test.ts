import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { checkReplicas, step, signal } from "./deck-fixture.ts";
import { devices } from "./three-devices.ts";

type Peer = Awaited<ReturnType<typeof devices>>["a"];

// Both slots deliberately start with the same text. Anki can reorder
// the field definitions without changing a single byte of this note's
// field data. Looking for edits to notes.flds cannot detect that move.
async function setup(t: TestContext) {
  const { a, b, c, reopen } = await devices(t);
  const [[nid, ntid]] = a.db.query("SELECT id,mid FROM notes ORDER BY id");
  const read = (p: Peer) => p.db.invoke<{ fields: string[] }>("GetNote", { nid });
  const edit = (p: Peer, fields: string[]) =>
    p.db.invoke("UpdateNotes", { notes: [{ ...read(p), fields }] });
  function swap(p: Peer) {
    const model = p.db.invoke<{ fields: { name: string }[] }>("GetNotetype", { ntid });
    model.fields.reverse();
    p.db.invoke("UpdateNotetype", model);
  }
  const labels = (p: Peer) =>
    p.db.query("SELECT name FROM fields WHERE ntid=? ORDER BY ord", [ntid]).map(([name]) => name);
  edit(a, ["same", "same"]);
  await checkReplicas([a, b, c], 0);
  assert.deepEqual(labels(a), ["Front", "Back"]);
  return { a, b, c, reopen, read, edit, labels, swap };
}

for (const first of ["edit", "swap"]) {
  test(
    "a field swap and an offline edit with identical original values, " + first + " first",
    async (t) => {
      const { a, b, c, reopen, read, edit, labels, swap } = await setup(t);
      swap(a);
      edit(b, ["same", "offline answer"]);
      b.db.close();
      const phone = reopen();
      const [winner, late] = first === "edit" ? [phone, a] : [a, phone];
      await step(winner);
      const page = await late.exchange(signal());

      // Stop exactly between the winning operation and our own echo.
      // A reload here must not expose an answer as a question.
      late.apply(2, page.changes[0]);
      assert.notEqual(read(late).fields[labels(late).indexOf("Front")], "offline answer");
      await checkReplicas([late, winner, c], 1);
      assert.deepEqual(
        page.changes.map((e) => e.verdict),
        ["accepted", "conflict"],
      );
      for (const peer of [a, phone, c]) {
        if (first === "swap") {
          const [entry] = peer.inspect(null).entries;
          assert.equal(entry.canRestore, false);
          assert.equal(entry.fields[0].name, "Back");
          assert.equal(entry.fields[0].retained, "offline answer");
          assert.throws(() => peer.resolve({ ...entry, choice: "restore" }));
        }
        assert.deepEqual(labels(peer), first === "edit" ? ["Front", "Back"] : ["Back", "Front"]);
        assert.deepEqual(
          read(peer).fields,
          first === "edit" ? ["same", "offline answer"] : ["same", "same"],
        );
      }
    },
  );
}

test("an edit following a losing offline swap cannot escape its original layout", async (t) => {
  const { a, b, c, swap, edit, read, labels } = await setup(t);
  swap(a);
  edit(a, ["answer after swap", "same"]);
  edit(b, ["same", "peer answer"]);
  await step(b);
  const page = await a.exchange(signal());
  assert.deepEqual(
    page.changes.map((row) => row.verdict),
    ["accepted", "conflict", "conflict"],
  );
  await checkReplicas([a, b, c], 2);
  assert.deepEqual(labels(a), ["Front", "Back"]);
  assert.deepEqual(read(a).fields, ["same", "peer answer"]);
  const [entry] = a.inspect(null).entries;
  assert.equal(entry.fields[0].name, "Back");
  assert.equal(entry.canRestore, false);
  // A fresh edit under the surviving order has no dependency on the
  // two rejected operations after their echoes have been retired.
  edit(a, ["fresh question", "peer answer"]);
  await checkReplicas([a, b, c], 2);
  assert.deepEqual(read(c).fields, ["fresh question", "peer answer"]);
});

test("a swap can follow queued edits and become the parent of the next offline edit", async (t) => {
  const { a, b, c, swap, edit, read, labels } = await setup(t);
  edit(a, ["first", "same"]);
  edit(a, ["first", "answer"]);
  swap(a);
  edit(a, ["last", "first"]);
  await checkReplicas([a, b, c], 0);
  assert.deepEqual(labels(c), ["Back", "Front"]);
  assert.deepEqual(read(c).fields, ["last", "first"]);
});

test("restart and another offline edit between a swap and its losing echo keep the old labels", async (t) => {
  const { a, b, c, reopen, read, edit, labels, swap } = await setup(t);
  swap(a);
  edit(b, ["same", "first offline answer"]);
  await step(a);
  const page = await b.exchange(signal());
  b.apply(2, page.changes[0]);
  b.db.close();
  const phone = reopen();
  assert.deepEqual(labels(phone), ["Front", "Back"]);
  assert.deepEqual(read(phone).fields, ["same", "first offline answer"]);
  edit(phone, ["new offline question", "first offline answer"]);
  phone.apply(3, page.changes[1]);
  assert.deepEqual(labels(phone), ["Front", "Back"]);
  assert.deepEqual(read(phone).fields, ["new offline question", "first offline answer"]);
  const last = await phone.exchange(signal());
  assert.deepEqual(
    last.changes.map((e) => e.verdict),
    ["conflict"],
  );
  await checkReplicas([phone, a, c], 2);
  assert.deepEqual(labels(phone), ["Back", "Front"]);
  assert.deepEqual(read(phone).fields, ["same", "same"]);
  assert.deepEqual(phone.db.query("SELECT * FROM orbit_shadow"), []);
});

test("a new card stays with its note when the owner is awaiting a layout decision", async (t) => {
  const { a, b, c, swap } = await setup(t);
  swap(a);
  const [[ntid]] = b.db.query("SELECT mid FROM notes ORDER BY id");
  const note = b.db.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["A new question", "A new answer"];
  b.db.invoke("AddNote", { note, deckId: 1 });
  await step(b);
  const page = await a.exchange(signal());
  a.apply(2, page.changes[0]);
  assert.deepEqual(a.db.query("SELECT id FROM cards WHERE nid NOT IN (SELECT id FROM notes)"), []);
  await checkReplicas([a, b, c], 1);
  assert.deepEqual(
    a.db.query(
      "SELECT count(*) FROM cards JOIN notes ON notes.id=cards.nid WHERE flds LIKE 'A new question%'",
    ),
    [[1]],
  );
});

test("an edit to a removed field survives for comparison and cannot overwrite a remaining slot", async (t) => {
  const { a, b, c, edit, labels, read } = await setup(t);
  const [[ntid]] = a.db.query("SELECT mid FROM notes ORDER BY id");
  const type = a.db.invoke<{ fields: unknown[]; templates: { config: { aFormat: string } }[] }>(
    "GetNotetype",
    { ntid },
  );
  type.fields.pop();
  type.templates[0].config.aFormat = "{{Front}}";
  a.db.invoke("UpdateNotetype", type);
  edit(b, ["same", "answer from removed field"]);
  await checkReplicas([a, b, c], 1);
  for (const device of [a, b, c]) {
    assert.deepEqual(labels(device), ["Front"]);
    assert.deepEqual(read(device).fields, ["same"]);
    const [entry] = device.inspect(null).entries;
    assert.equal(entry.canRestore, false);
    assert.equal(entry.fields[0].name, "Back");
    assert.equal(entry.fields[0].current, null);
    assert.equal(entry.fields[0].retained, "answer from removed field");
  }
});

test("failure installing the held layout leaves both cursor and the losing edit retryable", async (t) => {
  const { a, b, c, swap, edit, read, labels } = await setup(t);
  swap(a);
  edit(b, ["same", "offline answer"]);
  await step(a);
  const page = await b.exchange(signal());
  b.apply(2, page.changes[0]);
  const pending = b.pending();
  b.db.query(
    "CREATE TEMP TRIGGER reject_layout BEFORE INSERT ON fields BEGIN SELECT RAISE(ABORT,'no space'); END",
  );
  assert.throws(() => b.apply(3, page.changes[1]));
  b.db.query("DROP TRIGGER reject_layout");
  assert.deepEqual(b.pending(), pending);
  assert.deepEqual(read(b).fields, ["same", "offline answer"]);
  assert.deepEqual(labels(b), ["Front", "Back"]);
  await checkReplicas([b, a, c], 1);
  assert.deepEqual(labels(b), ["Back", "Front"]);
  assert.deepEqual(b.db.query("SELECT * FROM orbit_shadow"), []);
});
