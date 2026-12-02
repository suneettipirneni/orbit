import type { CoreCollection } from "@orbit/anki-core";
import type { Commands, NoteGridSourceRow } from "@orbit/contracts";
import { rowAppearance } from "./row-appearance.ts";
import { gridFaces } from "./content.ts";
import { chars, line, pageRecords, studyClock, missingDeck } from "./records.ts";
import { findIds, pageResults } from "./search.ts";

export function cardGridSource(
  core: CoreCollection,
  input: Commands["cardGridSource"]["input"],
): Commands["cardGridSource"]["output"] {
  const ids = findIds(core, { ...input, mode: "cards" }, input);
  const records = pageRecords(core);
  const page = pageResults(ids, input.page, input.pageSize ?? 50, (id) => {
    const { model, note, card, templateLabel: template } = records.data(id);
    const faces = gridFaces(core, id, false);
    return {
      id,
      template,
      ...rowAppearance(model, card.templateIdx),
      question: chars(faces.question, 300) || template,
      ...(input.includeAnswer ? { answer: faces.answer } : {}),
      noteFld: line(core, note.fields[model.config.sortFieldIdx]),
      retrievability:
        input.includeRetrievability === false
          ? null
          : (records.stats(id).fsrsRetrievability ?? null),
    };
  });
  return { ...page, clock: studyClock(core), missingDeck: missingDeck(core) };
}
export function notePage(core: CoreCollection, input: Commands["noteGridSource"]["input"]) {
  const ids = findIds(core, { ...input, mode: "notes" }, input);
  const records = pageRecords(core);
  return pageResults(ids, input.page, 50, (id): NoteGridSourceRow => {
    const note = records.note(id),
      model = records.model(note.notetypeId);
    const siblings = core.query("SELECT id, ord FROM cards WHERE nid = ? ORDER BY id", [id]);
    const first = siblings.length ? Number(siblings[0][0]) : undefined;
    const ordinal = siblings.length ? Number(siblings[0][1]) : undefined;
    return {
      id,
      title: chars(line(core, note.fields[model.config.sortFieldIdx]), 300) || "Empty sort field",
      noteType: model.name,
      tags: note.tags,
      cardCount: siblings.length,
      ...rowAppearance(model, ordinal),
      ...(first && input.includeFaces ? gridFaces(core, first, true) : {}),
      ...(first && input.includeRetrievability
        ? { retrievability: records.stats(first).fsrsRetrievability ?? null }
        : {}),
    };
  });
}
