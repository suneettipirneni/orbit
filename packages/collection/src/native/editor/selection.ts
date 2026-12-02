import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";

type Mode = "notes" | "cards";

export function selectedNotes(core: CoreCollection, mode: Mode, input: number[]) {
  if (
    (mode !== "notes" && mode !== "cards") ||
    !input.length ||
    input.some((i) => !Number.isSafeInteger(i) || i <= 0)
  )
    throw Error("Select cards or notes.");
  const ids = [...new Set(input)].sort((a, b) => a - b);
  if (mode === "notes") return ids;
  const rows = core.query("SELECT nid FROM cards WHERE id IN (SELECT value FROM json_each(?))", [
    JSON.stringify(ids),
  ]);
  if (rows.length !== ids.length)
    throw Error("Some selected cards no longer exist. Clear the selection and try again.");
  return [...new Set(rows.map(([n]) => Number(n)))].sort((a, b) => a - b);
}

export function countExistingNotes(core: CoreCollection, ids: number[]) {
  return Number(
    core.query("SELECT count(*) FROM notes WHERE id IN (SELECT value FROM json_each(?))", [
      JSON.stringify(ids),
    ])[0][0],
  );
}

export function noteSelectionSnapshot(core: CoreCollection, ids: number[]) {
  const digest = createHash("sha256");
  const byNote = new Map<number, number>(),
    byOrdinal = new Map<number, number>();
  let cards = 0;
  for (let start = 0; start < ids.length; start += 500) {
    const batch = ids.slice(start, start + 500);
    const params = [JSON.stringify(batch)];
    const notes = core.query(
      "SELECT id,guid,mid,tags,flds,sfld FROM notes WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",
      params,
    );
    if (notes.length !== batch.length)
      throw Error("Some selected notes no longer exist. Select the notes again.");
    const siblings = core.query(
      "SELECT id,nid,did,ord,type,queue,due,ivl,reps,lapses,odid,odue,left,factor,data,flags FROM cards WHERE nid IN (SELECT value FROM json_each(?)) ORDER BY id",
      params,
    );
    digest.update(JSON.stringify(notes)).update(JSON.stringify(siblings));
    cards += siblings.length;
    for (const card of siblings) {
      const nid = Number(card[1]),
        ord = Number(card[3]);
      byNote.set(nid, (byNote.get(nid) ?? 0) + 1);
      byOrdinal.set(ord, (byOrdinal.get(ord) ?? 0) + 1);
    }
  }
  return { digest: digest.digest("hex"), cards, byNote, byOrdinal };
}
