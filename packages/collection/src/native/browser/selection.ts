import type { CoreCollection } from "@orbit/anki-core";
import type { TagSelection } from "@orbit/contracts";

export function selectedIds(ids: number[]) {
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
    throw Error("Select cards or notes to change.");
  return [...new Set(ids)];
}
export function cardSelection(core: CoreCollection, input: number[]) {
  const ids = selectedIds(input);
  const rows = core.query(
    "select id,queue,nid from cards where id in (select value from json_each(?))",
    [JSON.stringify(ids)],
  );
  if (rows.length !== ids.length)
    throw Error("Some selected cards no longer exist. Clear the selection and try again.");
  return rows.map(([id, queue, nid]) => ({
    id: Number(id),
    queue: Number(queue),
    noteId: Number(nid),
  }));
}
export function selectedNotes(core: CoreCollection, input: TagSelection) {
  if ("cardIds" in input && !("noteIds" in input))
    return [...new Set(cardSelection(core, input.cardIds).map((card) => card.noteId))];
  if (!("noteIds" in input) || "cardIds" in input)
    throw Error("Select notes or cards to edit tags.");
  const ids = selectedIds(input.noteIds);
  const [[count]] = core.query(
    "select count(*) from notes where id in (select value from json_each(?))",
    [JSON.stringify(ids)],
  );
  if (Number(count) !== ids.length)
    throw Error("Some selected notes no longer exist. Select the notes again.");
  return ids;
}
