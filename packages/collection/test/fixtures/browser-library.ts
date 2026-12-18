import type { CoreCollection } from "@orbit/anki-core";

export const browserCardCount = 100_000;
export const browserDeckCount = 500;

// Both the desktop responsiveness test and sync navigation benchmark
// need the same large, searchable collection. Start with Anki's own
// Basic note so every copied row has a valid model and card template.
// Use only in a new profile before enabling sync capture.
export function seedBrowserLibrary(core: CoreCollection) {
  const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
  const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
  note.fields = ["Specimen", "Observation"];
  core.invoke("AddNote", { note, deckId: 1 });
  for (let i = 1; i < browserDeckCount; i++) {
    const deck = core.invoke<{ name: string }>("NewDeck");
    deck.name = "Group " + String(i).padStart(3, "0");
    core.invoke("AddDeck", deck);
  }
  // Copy the stock schema's single seed record in bulk, keeping IDs unique.
  core.query(`INSERT INTO notes
      WITH RECURSIVE series(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM series WHERE i < ${browserCardCount - 1})
      SELECT id+i,guid||i,mid,mod,usn,tags,'Specimen '||i||char(31)||'Observation '||i,'Specimen '||i,csum,flags,data FROM notes,series`);
  core.query(`INSERT INTO cards
      SELECT c.id+n.id-c.nid,n.id,did,ord,c.mod,c.usn,type,queue,due+n.id-c.nid,ivl,factor,reps,lapses,left,odue,odid,c.flags,c.data
      FROM cards c,notes n WHERE n.id != c.nid`);
}
