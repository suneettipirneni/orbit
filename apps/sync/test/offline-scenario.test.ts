import assert from "node:assert/strict";
import test from "node:test";
import { answer } from "./fixture.ts";
import { devices } from "./three-devices.ts";
import { assertConverged } from "./convergence.ts";
import { attachmentRound } from "./offline-attachment.ts";
import { replayFrom } from "./replay-prefix.ts";
import { scenario } from "./offline-scenario.ts";

// CI runs a short fixed list. Pass the reported number to reproduce
// one failure or a comma-separated list to exercise more orderings.
const seeds = (process.env.ORBIT_SYNC_SEEDS ?? "17,4083,95001").split(",").map(Number);
const signal = () => AbortSignal.timeout(5000);

for (const seed of seeds) {
  test(`offline grades, fields and renames survive partial replay (seed ${seed})`, async (t) => {
    assert(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff, "Use a 32-bit unsigned seed");
    const { a, b, c, reopen, ids, at, mediaConfig } = await devices(t);
    const peers = { Mac: a, phone: b, tablet: c };
    const plan = scenario(seed);
    const reviews: number[][] = [];
    const retained: string[] = [];

    for (const [round, cid] of ids.entries()) {
      const { order, finish, expected } = plan(round);
      const [[nid]] = a.db.query("SELECT nid FROM cards WHERE id=?", [cid]);
      const written = new Set<number>();
      // Nine concurrent actions followed by one creation and one deletion.
      const start = round * 11;
      const checkPrefixes = replayFrom(a, mediaConfig.Mac);
      let expectedState;
      if (process.env.ORBIT_SYNC_SEEDS) t.diagnostic(JSON.stringify({ round, order, finish }));

      // No device sees any other writer until all nine edits are on
      // disk. Record which local IDs should survive as alternatives.
      for (const writer of order) {
        const peer = peers[writer.device];
        for (const action of writer.actions) {
          if (action === "grade") {
            answer(peer.db, cid, writer.rating, at + round * 1000, writer.elapsed);
          } else if (action === "rename") {
            peer.db.invoke("RenameDeck", { deckId: 1, newName: writer.title });
          } else {
            const note = peer.db.invoke<{ fields: string[] }>("GetNote", { nid });
            note.fields[writer.field] = writer.text;
            peer.db.invoke("UpdateNotes", { notes: [note] });
          }
          const competingGrade = action === "grade" && writer !== order[0];
          const competingField = action === "edit" && written.has(writer.field);
          if (competingGrade || competingField) retained.push(peer.pending().packets.at(-1)!.id);
          if (action === "edit") written.add(writer.field);
        }
        assert.equal(peer.status().pending, 3);
      }

      // exchange() stores the upload on the server but leaves local
      // replay to us. Lose part (or all) of the response. Deliver each
      // saved entry twice, then restart the phone with work outstanding.
      for (const [index, writer] of order.entries()) {
        const peer = peers[writer.device];
        const page = await peer.exchange(signal());
        assert.equal(page.head, start + (index + 1) * 3);
        if (index === order.length - 1) expectedState = await checkPrefixes(page.changes);
        for (const row of page.changes.slice(0, writer.take)) {
          peer.apply(row.cursor, row);
          assert.deepEqual(peer.apply(row.cursor, row).changed, []);
        }
        assert.equal(peer.status().cursor, start + writer.take);
        assert(peer.status().pending > 0);
      }
      const saved = peers.phone.pending();
      peers.phone.db.close();
      peers.phone = reopen();
      assert.deepEqual(peers.phone.pending(), saved);
      reviews.push([cid, expected.ease, expected.elapsed]);

      // step() is the real catch-up path. All nine changes fit on one
      // page. A duplicate upload must never create position ten.
      for (const device of finish) {
        const peer = peers[device];
        await peer.step(false, signal());
        assert.deepEqual(peer.status(), {
          cursor: start + 9,
          pending: 0,
          conflicts: retained.length,
        });
        assert.deepEqual(
          peer.db.query("SELECT id FROM orbit_conflicts ORDER BY cursor"),
          retained.map((id) => [id]),
        );
        assert.deepEqual(peer.db.query("SELECT cid,ease,time FROM revlog ORDER BY cid"), reviews);
        assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE id=1"), [[expected.title]]);
        assert.deepEqual(peer.db.query("SELECT flds FROM notes WHERE id=?", [nid]), [
          [expected.fields.join("\x1f")],
        ]);
        assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
      }
      // The small model above can predict which answers count. Compare
      // the full schedules and daily counters separately, so a correct
      // history with an incorrect next due date still fails the test.
      for (const table of ["cards", "decks", "notes", "revlog"]) {
        const sql = "SELECT * FROM " + table + " ORDER BY id";
        assert.deepEqual(peers.phone.db.query(sql), a.db.query(sql));
        assert.deepEqual(c.db.query(sql), a.db.query(sql));
      }
      // Compare the writers, who all had provisional edits, against
      // a reader that only ever saw the relay's ordered decisions.
      assert(expectedState);
      assertConverged(Object.values(peers), start + 9, expectedState);
      await attachmentRound(peers, mediaConfig, finish, round);
    }
  });
}
