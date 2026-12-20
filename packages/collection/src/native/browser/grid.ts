import type { CoreCollection } from "@orbit/anki.js";
import type { Commands, NoteGridSourceRow } from "@orbit/contracts";
import { rowAppearance } from "./row-appearance.ts";
import { gridFaces } from "./content.ts";
import { noteTags } from "../../editor-source.ts";
import { templateNames, chars, line, pageRecords, studyClock, missingDeck } from "./records.ts";
import { pageResults } from "./search.ts";

// A page can contain many siblings with the same long fields. Transfer
// each note once and keep the result in Anki's search order.
function gridNotes(core: CoreCollection, ids: number[], records: ReturnType<typeof pageRecords>) {
  const rows = core.query(
    "SELECT id,CAST(mid AS TEXT),flds,tags FROM notes WHERE id IN (SELECT value FROM json_each(?))",
    [JSON.stringify(ids)],
  );
  return new Map(
    rows.map(([id, mid, fields, tags]) => {
      const model = records.model(String(mid));
      const sort = model.config.sortFieldIdx;
      const title = line(core, String(fields).split("\x1f", sort + 1)[sort] ?? "");
      return [Number(id), { model, title, tags: String(tags) }];
    }),
  );
}

export function cardGridSource(
  core: CoreCollection,
  input: Commands["cardGridSource"]["input"],
): Commands["cardGridSource"]["output"] {
  const records = pageRecords(core);
  const page = pageResults(core, "cards", input, input.pageSize ?? 50);
  if (!page.rows.length)
    return { ...page, rows: [], clock: studyClock(core), missingDeck: missingDeck(core) };
  const cards = new Map(
    core
      .query("SELECT id,nid,ord FROM cards WHERE id IN (SELECT value FROM json_each(?))", [
        JSON.stringify(page.rows),
      ])
      .map(([id, nid, ord]) => [Number(id), { noteId: Number(nid), ordinal: Number(ord) }]),
  );
  const notes = gridNotes(
    core,
    Array.from(cards.values(), (card) => card.noteId),
    records,
  );
  const rows = page.rows.map((id) => {
    const { noteId, ordinal } = cards.get(id)!;
    const { model, title } = notes.get(noteId)!;
    const { templateLabel: template } = templateNames(model, ordinal);
    const faces = gridFaces(core, id, false, !!input.includeAnswer);
    return {
      id,
      template,
      ...rowAppearance(model, ordinal),
      question: chars(faces.question, 300) || template,
      ...(input.includeAnswer ? { answer: faces.answer } : {}),
      noteFld: title,
      retrievability:
        input.includeRetrievability === false
          ? null
          : (records.stats(id).fsrsRetrievability ?? null),
    };
  });
  return { ...page, rows, clock: studyClock(core), missingDeck: missingDeck(core) };
}
export function notePage(core: CoreCollection, input: Commands["noteGridSource"]["input"]) {
  const records = pageRecords(core);
  const page = pageResults(core, "notes", input, 50);
  if (!page.rows.length) return { ...page, rows: [] };
  const notes = gridNotes(core, page.rows, records);
  // The first sibling by ID supplies the template, even if the search
  // matched a different sibling. Notes with no cards remain visible.
  const siblings = new Map(
    core
      .query(
        `SELECT nid, min(id), count(*), ord FROM cards
      WHERE nid IN (SELECT value FROM json_each(?)) GROUP BY nid`,
        [JSON.stringify(page.rows)],
      )
      .map(([nid, id, count, ord]) => [
        Number(nid),
        { first: Number(id), count: Number(count), ordinal: Number(ord) },
      ]),
  );
  const rows = page.rows.map((id): NoteGridSourceRow => {
    const { model, title, tags } = notes.get(id)!;
    const sibling = siblings.get(id);
    const first = sibling?.first;
    return {
      id,
      title: chars(title, 300) || "Empty sort field",
      noteType: model.name,
      tags: noteTags(tags),
      cardCount: sibling?.count ?? 0,
      ...rowAppearance(model, sibling?.ordinal),
      ...(first && input.includeFaces ? gridFaces(core, first, true) : {}),
      ...(first && input.includeRetrievability
        ? { retrievability: records.stats(first).fsrsRetrievability ?? null }
        : {}),
    };
  });
  return { ...page, rows };
}
