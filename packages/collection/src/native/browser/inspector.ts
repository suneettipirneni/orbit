import type { CoreCollection } from "@orbit/anki-core";
import { renderFaces } from "@orbit/anki-renderer/node";
import type { Commands, CardInfo } from "@orbit/contracts";
import { cardState } from "../../card-state.ts";
import {
  type NoteRecord,
  type ModelRecord,
  type ReviewEntry,
  chars,
  pageRecords,
  missingDeck,
} from "./records.ts";
import { infoSides } from "./content.ts";

function deckName(core: CoreCollection, did: string) {
  try {
    return core.invoke<{ name: string }>("GetDeck", { did }).name;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR") throw error;
    return missingDeck(core);
  }
}
function reviewEvent(row: ReviewEntry) {
  return {
    timestamp: Number(row.time),
    rating: row.buttonChosen,
    kind: row.reviewKind[0] + row.reviewKind.slice(1).toLowerCase(),
    intervalSeconds: row.interval,
    seconds: row.takenSecs,
  };
}

function content(
  core: CoreCollection,
  id: number,
  { note, model }: { note: NoteRecord; model: ModelRecord },
) {
  const { front, back } = infoSides(core, id);
  const fields = note.fields.map((text, i) => ({
    name: model.fields[i].name,
    value: core.invoke<{ val: string }>("StripHtml", { text, mode: "PRESERVE_MEDIA_FILENAMES" })
      .val,
  }));
  return {
    fields,
    tags: note.tags,
    question: front.text,
    answer: back.text,
    questionMedia: front.media,
    answerMedia: back.media,
  };
}

// The sidebar only needs the latest eight entries and their total count.
// GetReviewLogs skips the FSRS history calculation used by full Card Info.
export function cardInspector(
  core: CoreCollection,
  id: number,
): Commands["cardInspector"]["output"] {
  const data = pageRecords(core).data(id);
  const { entries } = core.invoke<{ entries: ReviewEntry[] }>("GetReviewLogs", { cid: id });
  const { fields, tags, question, questionMedia, answerMedia } = content(core, id, data);
  return {
    fields,
    tags,
    question,
    questionMedia,
    answerMedia,
    reviews: data.card.reps,
    lapses: data.card.lapses,
    intervalDays: data.card.interval,
    logCount: entries.length,
    log: entries.slice(0, 8).map(reviewEvent),
  };
}

export function cardInfo(core: CoreCollection, id: number): CardInfo {
  const records = pageRecords(core);
  const data = records.data(id);
  const { card, templateLabel, model } = data;
  const stats = records.stats(id);
  return {
    id,
    noteId: Number(card.noteId),
    flag: card.flags & 7,
    ...content(core, id, data),
    intervalDays: stats.interval,
    reviews: stats.reviews,
    lapses: stats.lapses,
    deck: deckName(core, card.deckId),
    template: templateLabel,
    noteType: model.name,
    state: cardState(card.queue, card.ctype),
    dueDate: stats.dueDate === undefined ? null : Number(stats.dueDate),
    duePosition: stats.duePosition ?? null,
    preset: stats.preset,
    memory: stats.memoryState ?? null,
    retrievability: stats.fsrsRetrievability ?? null,
    log: stats.revlog.map(reviewEvent),
  };
}
export function previewFace(
  core: CoreCollection,
  input: Commands["previewFace"]["input"],
): Commands["previewFace"]["output"] {
  const { card, note, model, template } = pageRecords(core).data(input.cardId);
  return {
    ...renderFaces(core, input, !!input.includeAnswer),
    deck: deckName(core, Number(card.originalDeckId) ? card.originalDeckId : card.deckId),
    template,
    noteType: model.name,
    tags: note.tags,
  };
}
export function catalogSampleFaces(
  core: CoreCollection,
  ids: number[],
): Commands["catalogSampleFaces"]["output"] {
  function sample(side: ReturnType<typeof infoSides>["front"]) {
    const image = side.media.find((media) => media.kind === "image")?.name;
    const text = chars(
      side.text ||
        side.media
          .filter((media) => media.name !== image)
          .map((media) => media.name)
          .join(", "),
      240,
    );
    return { text, image };
  }
  return ids.map((id) => {
    const sides = infoSides(core, id, "");
    const front = sample(sides.front),
      back = sample(sides.back);
    return {
      front: front.text,
      back: back.text,
      ...(front.image ? { frontImage: front.image } : {}),
      ...(back.image ? { backImage: back.image } : {}),
    };
  });
}
