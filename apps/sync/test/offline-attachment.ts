import assert from "node:assert/strict";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mediaJobs } from "../../../packages/collection/src/native/orbit-media-jobs.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { assertConverged } from "./convergence.ts";
import type { devices } from "./three-devices.ts";

type Group = Awaited<ReturnType<typeof devices>>;
type Device = keyof Group["mediaConfig"];

// Exercise both clocks in every round. An image is a separate operation
// from its note. Here the first writer adds a sound, then a different
// device deletes the note and explicitly removes its file. The collection
// keeps a tombstone for the note and card, so a returning replica can
// distinguish "deleted" from "has not downloaded yet".
//
//   collection: grade + edits --> note with reference --> delete note
//   media:          idle     --> one small sound     --> delete file
//   compare:         ^                  ^                    ^
export async function attachmentRound(
  peers: Record<Device, Group["a"]>,
  config: Group["mediaConfig"],
  order: Device[],
  round: number,
) {
  const copies = order.map((device) => {
    const peer = peers[device];
    const directory = peer.db.mediaDirectory;
    const jobs = mediaJobs(peer.db, async (work) => work());
    const media = openOrbitMedia(directory, config[device], jobs);
    return { peer, media, directory };
  });
  const start = copies[0].peer.status().cursor;
  const name = "lesson-" + round + ".mp3";
  const data = Buffer.from("recording " + round);
  const prompt = "Listen [sound:" + name + "]";

  // Push the writer first, then drain both channels on all three devices.
  // A small file and its later deletion each use exactly one log entry.
  async function drain(writer: number, offset: number) {
    for (const copy of [copies[writer], ...copies.filter((_, i) => i !== writer)]) {
      await copy.peer.step(false, AbortSignal.timeout(5000));
      await copy.media.step(false);
      assert.deepEqual(await copy.media.status(), {
        cursor: 2 * round + offset,
        pending: 0,
        conflicts: 0,
        receiving: 0,
      });
    }
    assertConverged(
      copies.map((c) => c.peer),
      start + offset,
    );
  }
  try {
    const { db } = copies[0].peer;
    const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = [prompt, "Answer"];
    writeFileSync(join(db.mediaDirectory, name), data);
    db.invoke("AddNote", { note, deckId: 1 });
    const [[nid, cid]] = db.query(
      "SELECT n.id,c.id FROM notes n JOIN cards c ON c.nid=n.id WHERE n.flds=?",
      [note.fields.join("\x1f")],
    );
    await drain(0, 1);
    for (const { peer, directory } of copies) {
      assert.deepEqual(peer.db.query("SELECT flds FROM notes WHERE id=?", [nid]), [
        [prompt + "\x1fAnswer"],
      ]);
      assert.deepEqual(readFileSync(join(directory, name)), data);
    }
    copies[1].peer.db.invoke("RemoveNotes", { noteIds: [nid] });
    unlinkSync(join(copies[1].directory, name));
    await drain(1, 2);
    for (const { peer, directory } of copies) {
      assert.deepEqual(peer.db.query("SELECT id FROM notes WHERE id=?", [nid]), []);
      assert.deepEqual(peer.db.query("SELECT id FROM cards WHERE id=?", [cid]), []);
      assert.deepEqual(
        peer.db.query(
          "SELECT type,oid FROM graves WHERE (type=0 AND oid=?) OR (type=1 AND oid=?) ORDER BY type",
          [cid, nid],
        ),
        [
          [0, cid],
          [1, nid],
        ],
      );
      assert(!existsSync(join(directory, name)));
    }
  } finally {
    for (const { media } of copies) media.close();
  }
}
