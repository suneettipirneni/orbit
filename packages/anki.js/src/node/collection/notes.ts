import type { CoreCollection } from "@orbit/anki.js";
import type { AnkiNote } from "../../types.ts";
import type { NoteDraft } from "../collection.ts";

interface Note {
  /** Identifier for this note. */
  id: string;
  /** Identifier of the Anki note type. */
  notetypeId: string;
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Tags included in this note. */
  tags: string[];
}

type NotePatch = { fields?: Record<string, string>; tags?: string[] };

function fieldNames(core: CoreCollection, note: Note) {
  return core.invoke<{ vals: string[] }>("GetFieldNames", { ntid: note.notetypeId }).vals;
}

function fill(core: CoreCollection, note: Note, patch: NotePatch) {
  const names = fieldNames(core, note);
  for (const [name, value] of Object.entries(patch.fields ?? {})) {
    const ordinal = names.indexOf(name);
    if (ordinal < 0) throw Error("Unknown note field: " + name);
    if (typeof value !== "string") throw Error("Field " + name + " must contain text.");
    note.fields[ordinal] = value;
  }
  if (patch.tags !== undefined) note.tags = patch.tags;
  return note;
}

export function draftNote(core: CoreCollection, draft: NoteDraft) {
  return fill(core, core.invoke<Note>("NewNote", { ntid: draft.noteTypeId }), draft);
}

export function getNote(core: CoreCollection, id: number | string): AnkiNote {
  const note = core.invoke<Note>("GetNote", { nid: id });
  const { cids } = core.invoke<{ cids: string[] }>("CardsOfNote", { nid: id });
  return {
    id: Number(note.id),
    guid: note.guid,
    noteTypeId: Number(note.notetypeId),
    fields: Object.fromEntries(fieldNames(core, note).map((name, ord) => [name, note.fields[ord]])),
    tags: note.tags,
    cardIds: cids.map(Number),
  };
}

export function addNote(core: CoreCollection, draft: NoteDraft & { deckId: number }) {
  const note = draftNote(core, draft);
  core.invoke("GetDeck", { did: draft.deckId });
  const { noteId } = core.invoke<{ noteId: string }>("AddNote", { note, deckId: draft.deckId });
  return getNote(core, noteId);
}

export function updateNote(core: CoreCollection, id: number, patch: NotePatch) {
  const note = fill(core, core.invoke<Note>("GetNote", { nid: id }), patch);
  core.invoke("UpdateNotes", { notes: [note] });
  return getNote(core, id);
}
