import type { CoreCollection } from "@orbit/anki.js";
export interface CardRecord {
  /** Identifier for this card record. */
  id: string;
  /** Identifier of the underlying note. */
  noteId: string;
  /** Identifier of the deck in the collection. */
  deckId: string;
  /** Home deck recorded before filtered study. */
  originalDeckId: string;
  /** Number of flags in the current scope. */
  flags: number;
  /** Scheduling queue that currently owns this card. */
  queue: number;
  /** Anki card type code. */
  ctype: number;
  /** Card ordinal within the note. */
  templateIdx: number;
  /** Number of times the card has been answered. */
  reps: number;
  /** Number of times a review returned to learning. */
  lapses: number;
  /** Review interval recorded by the scheduler. */
  interval: number;
}
export interface NoteRecord {
  /** Identifier for this note record. */
  id: string;
  /** Identifier of the Anki note type. */
  notetypeId: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Tags included in this note record. */
  tags: string[];
}
export interface ModelRecord {
  /** Name identifying this model record. */
  name: string;
  /** Configuration supplied by the collection. */
  config: { sortFieldIdx: number; kind: string };
  /** Note fields in schema order. */
  fields: { name: string; config: { rtl: boolean } }[];
  /** Templates included in this model record. */
  templates: { name: string; config: { browserFontName: string; browserFontSize: number } }[];
}
export interface ReviewEntry {
  /** Time recorded for this event. */
  time: string;
  /** Answer button recorded in the review log. */
  buttonChosen: number;
  /** Scheduler classification for this review. */
  reviewKind: string;
  /** Review interval recorded by the scheduler. */
  interval: number;
  /** Time spent answering in seconds. */
  takenSecs: number;
}
interface Stats {
  /** Deck name or path in the collection. */
  deck: string;
  /** Date the card is due for review. */
  dueDate?: string;
  /** Position in the new card queue. */
  duePosition?: number;
  /** Review interval recorded by the scheduler. */
  interval: number;
  /** Number of reviews in the current scope. */
  reviews: number;
  /** Number of times a review returned to learning. */
  lapses: number;
  /** Scheduling preset associated with this deck. */
  preset: string;
  /** Memory state used by the scheduler. */
  memoryState?: { difficulty: number; stability: number };
  /** Estimated probability of recalling the card. */
  fsrsRetrievability?: number;
  /** Review history used for scheduling and statistics. */
  revlog: ReviewEntry[];
}
export function templateNames(model: ModelRecord, ordinal: number) {
  const cloze = model.config.kind === "KIND_CLOZE";
  const template = model.templates[cloze ? 0 : ordinal].name;
  return { template, templateLabel: cloze ? `Cloze ${ordinal + 1}` : template };
}

export function pageRecords(core: CoreCollection) {
  // Models and sibling notes repeat within a page. The cache lives for one command so edits are immediately visible.
  const models = new Map<string, ModelRecord>(),
    notes = new Map<string, NoteRecord>();
  function note(id: string | number) {
    const key = String(id);
    let record = notes.get(key);
    if (!record) {
      record = core.invoke<NoteRecord>("GetNote", { nid: id });
      notes.set(key, record);
    }
    return record;
  }
  function model(id: string) {
    let record = models.get(id);
    if (!record) {
      record = core.invoke<ModelRecord>("GetNotetype", { ntid: id });
      models.set(id, record);
    }
    return record;
  }
  function card(id: number) {
    return core.invoke<CardRecord>("GetCard", { cid: id });
  }
  function data(cardId: number) {
    const c = card(cardId),
      n = note(c.noteId),
      m = model(n.notetypeId);
    return { card: c, note: n, model: m, ...templateNames(m, c.templateIdx) };
  }
  return {
    card,
    note,
    model,
    data,
    stats: (id: number) => core.invoke<Stats>("CardStats", { cid: id }),
  };
}
export function studyClock(core: CoreCollection) {
  const now = Math.floor(Date.now() / 1000);
  const { daysElapsed: today } = core.invoke<{ daysElapsed: number }>("SchedTimingToday");
  return { today, now };
}
export function line(core: CoreCollection, text: string) {
  // Leave markup, entities, tags, line breaks and Unicode edge whitespace
  // to Anki. Already single-line plain text needs no native round trip.
  if (!/[<&[\n]|^\p{White_Space}|\p{White_Space}$/u.test(text)) return text;
  return core.invoke<{ val: string }>("HtmlToTextLine", { text, preserveMediaFilenames: true }).val;
}
export function chars(text: string, length: number) {
  if (text.length <= length) return text;
  // Count Unicode scalars only up to the excerpt boundary. Converting an
  // entire long field into an array can dwarf the page it appears on.
  let end = 0;
  for (const scalar of text) {
    if (length-- === 0) break;
    end += scalar.length;
  }
  return text.slice(0, end);
}

export function missingDeck(core: CoreCollection) {
  return core.invoke<{ val: string }>("TranslateString", { moduleIndex: 12, messageIndex: 23 }).val;
}
