import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { contentMediaFilename } from "../../../packages/anki-renderer/src/node/media-filename.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { importFile } from "../../../packages/collection/src/native/transfers/import-results.ts";
import { enroll } from "../enroll.ts";
import { joinReplica } from "../join.ts";
import { digest } from "../pairing/format.ts";
import { add, copies } from "./compare-fixture.ts";
import { answer, startRelay } from "./fixture.ts";

// Two existing profiles -> review -> new package -> separate enrolled
// copy -> ordinary native import -> encrypted changes -> fresh replica.
// Neither input is ever an import destination, even after the last step.
test("preview and import the unique deck from another profile without replacing either original", async (t) => {
  const { root, first, second, time, output, cleanup } = copies(t);
  let id;
  {
    using db = openCollection(second);
    const deck = libraryCommands(db, "B").createDeck({ name: "Science::Planets" });
    const added = add(db, 'Mars <img src="moon.png">', deck.id);
    id = added.note;
    answer(db, added.card, "EASY", time + 1000, 940);
    writeFileSync(join(db.mediaDirectory, "moon.png"), "satellite");
    writeFileSync(join(db.mediaDirectory, "private.png"), "leave behind");
    add(db, 'Leave this behind <img src="missing.png">');
    // An unrelated edit and grade belong only to the original B.
    const [[card, nid]] = db.query("SELECT id,nid FROM cards WHERE reps=0");
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[1] = "Other draft";
    db.invoke("UpdateNotes", { notes: [note] });
    answer(db, card, "EASY", time + 2000, 1200);
  }
  const originals = () => [first, second].map((p) => digest(readFileSync(p)));
  const before = originals();
  const compare = (...args: string[]) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL("../compare.ts", import.meta.url)), first, second, ...args],
        {
          encoding: "utf8",
        },
      ),
    );
  const preview = compare("--ids");
  assert.equal(preview.eligibleNoteIds.length, 2);
  assert(preview.eligibleNoteIds.includes(id));
  assert.equal(preview.packageMedia.missing, 1);
  assert.equal(preview.notes.changed, 1);
  assert.equal(preview.reviews.secondOnly, 2);
  assert.equal(preview.eligible.reviews, 1);
  assert(!existsSync(output));
  const subset = compare("--only", String(id), "--ids");
  assert.deepEqual(subset.selectedNoteIds, [id]);
  assert.equal(subset.packageMedia.missing, 0);
  assert.notEqual(subset.token, preview.token);
  const result = compare("--only", String(id), "--export-unique", subset.token, output);
  assert.equal(result.archive.mediaFiles, 1);
  const { mac, relay, invitation } = await enroll(
    first,
    join(root, "pair"),
    "http://127.0.0.1:4181/v1/changes",
  );
  const { url } = await startRelay(cleanup, relay);
  const phone = join(root, "phone");
  await joinReplica({ ...JSON.parse(readFileSync(invitation, "utf8")), url }, phone);
  const link = (path: string) => ({
    ...JSON.parse(readFileSync(join(path, "orbit-sync.json"), "utf8")),
    url,
  });
  using host = openCollection(join(mac, "collection.anki2"));
  const writer = replica(host, link(mac));
  importFile(host, output, {
    with_scheduling: true,
    with_deck_configs: false,
    merge_notetypes: false,
    update_notes: 2,
    update_notetypes: 2,
  });
  assert.equal(writer.status().pending, 1);
  await writer.step(false, AbortSignal.timeout(5000));
  using db = openCollection(join(phone, "collection.anki2"));
  const peer = replica(db, link(phone));
  await peer.step(false, AbortSignal.timeout(5000));
  assert.deepEqual(peer.status(), { cursor: 1, conflicts: 0, pending: 0 });
  for (const collection of [host, db]) {
    assert.deepEqual(collection.query("SELECT count(*) FROM notes"), [[3]]);
    assert.deepEqual(collection.query("SELECT flds FROM notes WHERE flds LIKE 'Shared%'"), [
      ["Shared\x1fAnswer"],
    ]);
    assert.deepEqual(collection.query("SELECT ease,time FROM revlog ORDER BY id"), [
      [4, 1300],
      [4, 940],
    ]);
    assert.deepEqual(
      collection.query(
        "SELECT d.name,c.reps FROM cards c JOIN notes n ON n.id=c.nid JOIN decks d ON c.did=d.id WHERE n.flds LIKE 'Mars%'",
      ),
      [["Science\x1fPlanets", 1]],
    );
  }
  // The package keeps the original name. A linked import binds the
  // reference to these bytes before either device exchanges media.
  const filename = contentMediaFilename(
    "moon.png",
    createHash("sha256").update("satellite").digest("hex"),
  );
  for (const [path, collection] of [
    [mac, host],
    [phone, db],
  ] as const) {
    const media = openOrbitMedia(collection.mediaDirectory, link(path));
    try {
      for (let i = 0; i < 10; i++) {
        const page = await media.step(false);
        if (!page.more && !page.pending) break;
      }
      assert.deepEqual(collection.query("SELECT flds FROM notes WHERE flds LIKE 'Mars%'"), [
        [`Mars <img src="${filename}">\x1fAnswer`],
      ]);
      assert.equal(readFileSync(join(collection.mediaDirectory, filename), "utf8"), "satellite");
      assert(!existsSync(join(collection.mediaDirectory, "private.png")));
    } finally {
      media.close();
    }
  }
  assert.deepEqual(originals(), before);
});
