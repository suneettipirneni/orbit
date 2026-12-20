import type { CoreCollection } from "@orbit/anki-core";
export interface CardRecord {
  id: string;
  noteId: string;
  deckId: string;
  originalDeckId: string;
  flags: number;
  queue: number;
  ctype: number;
  templateIdx: number;
  reps: number;
  lapses: number;
  interval: number;
}
export interface NoteRecord {
  id: string;
  notetypeId: string;
  fields: string[];
  tags: string[];
}
export interface ModelRecord {
  name: string;
  config: { sortFieldIdx: number; kind: string };
  fields: { name: string; config: { rtl: boolean } }[];
  templates: { name: string; config: { browserFontName: string; browserFontSize: number } }[];
}
export interface ReviewEntry {
  time: string;
  buttonChosen: number;
  reviewKind: string;
  interval: number;
  takenSecs: number;
}
interface Stats {
  deck: string;
  dueDate?: string;
  duePosition?: number;
  interval: number;
  reviews: number;
  lapses: number;
  preset: string;
  memoryState?: { difficulty: number; stability: number };
  fsrsRetrievability?: number;
  revlog: ReviewEntry[];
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
    const cloze = m.config.kind === "KIND_CLOZE";
    const template = m.templates[cloze ? 0 : c.templateIdx].name;
    return {
      card: c,
      note: n,
      model: m,
      template,
      templateLabel: cloze ? `Cloze ${c.templateIdx + 1}` : template,
    };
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
  return core.invoke<{ val: string }>("HtmlToTextLine", { text, preserveMediaFilenames: true }).val;
}
export function chars(text: string, length: number) {
  return Array.from(text).slice(0, length).join("");
}

export function missingDeck(core: CoreCollection) {
  return core.invoke<{ val: string }>("TranslateString", { moduleIndex: 12, messageIndex: 23 }).val;
}
