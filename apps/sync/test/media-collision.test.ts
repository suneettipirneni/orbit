import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { mediaJobs } from "../../../packages/collection/src/native/orbit-media-jobs.ts";
import { noteImage } from "../../api/src/note-image.ts";
import { storeAttachment } from "../../api/src/media-addition.ts";
import { checkReplicas } from "./deck-fixture.ts";
import { fixture } from "./fixture.ts";

// The editors only know their own directory. Both can be empty at the
// same moment, and neither device can consult the relay before saving.
// Exercise the same public calls that return the references to the editor.
async function attach(folder: string, label: string) {
  const engine = startWorkspaceEngine({
    databasePath: join(folder, "collection.anki2"),
    profile: label,
  });
  try {
    const image = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), Buffer.from(label)]);
    const sound = Buffer.from("recording " + label);
    const uploaded = await noteImage(engine.call, {
      name: "chart.png",
      data: image.toString("base64"),
    });
    assert("name" in uploaded);
    const picture = uploaded.name;
    const { name: audio } = await storeAttachment(engine.call, "voice.mp3", [sound], 1024);
    return {
      image,
      sound,
      picture,
      audio,
      html: '<img src="' + picture + '">[sound:' + audio + "]",
    };
  } finally {
    engine.close();
    await engine.closed;
  }
}

test("offline attachments with identical input names retain the bytes each note selected", async (t) => {
  const group = fixture(t);
  const folders = [group.mac, group.phone];
  const saved = await Promise.all(folders.map((folder, i) => attach(folder, "author" + i)));
  assert.notEqual(saved[0].picture, saved[1].picture);
  assert.notEqual(saved[0].audio, saved[1].audio);
  // Save to independent notes while offline. Restart both authors with
  // pending edits before the relay exists, then exchange in opposite orders.
  for (const [i, folder] of folders.entries()) {
    const { db } = group.connect(folder);
    const [[nid]] = db.query("SELECT id FROM notes ORDER BY id LIMIT 1 OFFSET ?", [i]);
    const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
    note.fields[1] = saved[i].html;
    db.invoke("UpdateNotes", { notes: [note] });
    db.close();
  }
  group.config.url = (await group.startRelay()).url;
  const peers = folders.map((folder) => group.connect(folder));
  await checkReplicas(peers, 0);
  const journals = peers.map(({ db }, i) => {
    const journal = openOrbitMedia(
      db.mediaDirectory,
      group.configFor(folders[i]),
      mediaJobs(db, async (work) => work()),
    );
    group.cleanup.push(() => journal.close());
    return journal;
  });
  for (const journal of [journals[1], journals[0], journals[1]]) {
    for (let i = 0; ; i++) {
      assert(i < 12, "media did not converge");
      const page = await journal.step(false);
      assert.equal(page.conflicts, 0);
      if (!page.more && !page.pending) break;
    }
  }
  for (const { db } of peers) {
    const notes = db.query("SELECT id FROM notes ORDER BY id LIMIT 2");
    for (const [i, [nid]] of notes.entries()) {
      const { fields } = db.invoke<{ fields: string[] }>("GetNote", { nid });
      assert.equal(fields[1], saved[i].html);
      assert.deepEqual(readFileSync(join(db.mediaDirectory, saved[i].picture)), saved[i].image);
      assert.deepEqual(readFileSync(join(db.mediaDirectory, saved[i].audio)), saved[i].sound);
    }
  }
});
