import { DatabaseSync } from "node:sqlite";
import { openAnkiCollection } from "@orbit/anki-renderer/node";

// Add mature cards between launches so the original new card remains available to study.
export async function addPresetReviewHistory(path: string, deckId: number) {
  const collection = await openAnkiCollection(path);
  const noteIds: number[] = [];
  try {
    const basic = (await collection.noteTypes()).find((type) => type.name === "Basic")!;
    for (let index = 0; index < 40; index++) {
      const note = await collection.addNote({
        deckId,
        noteTypeId: basic.id,
        fields: { Front: "History " + index, Back: "Answer" },
      });
      noteIds.push(note.id);
    }
  } finally {
    await collection.close();
  }
  using db = new DatabaseSync(path);
  const lookup = db.prepare("SELECT id FROM cards WHERE nid=?");
  const log = db.prepare("INSERT INTO revlog VALUES(?,?,0,3,30,0,2500,1500,?)");
  const schedule = db.prepare("UPDATE cards SET queue=2,type=2,reps=5,ivl=30,due=10000 WHERE id=?");
  const day = 86400000;
  const today = Math.floor(Date.now() / day) * day;
  db.exec("BEGIN");
  for (const [index, noteId] of noteIds.entries()) {
    const cid = lookup.get(noteId)!.id;
    for (let review = 0; review < 5; review++)
      log.run(today - (150 - 30 * review) * day + index, cid, review ? 1 : 0);
    schedule.run(cid);
  }
  db.exec("COMMIT");
}
