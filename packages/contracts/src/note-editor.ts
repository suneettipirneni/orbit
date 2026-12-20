import type { BrowserTemplateSettings } from "@orbit/anki.js/types";

export type EditTarget = { cardId: number } | { noteId: number };
export interface ReviewEditTarget {
  /** Identifies the active review session. */
  sessionId: string;
  /** Identifier of the card in the collection. */
  cardId: number;
}
export type NoteEditorTarget = EditTarget | { copy: EditTarget };
export interface CardFields {
  /** Date the card is due for review. */
  dueDate: number | null;
  /** Position in the new card queue. */
  duePosition: number | null;
  /** Note fields in schema order. */
  fields: { name: string; value: string }[];
  /** Tags included in this card fields. */
  tags: string[];
}
export interface NoteTemplate {
  /** Deck that should receive the generated cards. */
  targetDeckId?: string | null;
  /** Optional browser-specific template overrides. */
  browser?: BrowserTemplateSettings;
  /** Name identifying this note template. */
  name: string;
  /** Content for the front side of the card. */
  front: string;
  /** Content for the back side of the card. */
  back: string;
}
export interface EditableNote {
  /** Field mapping for the source image and masks. */
  occlusionFields?: { masks: number; image: number };
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Zero-based position in Anki's stored order. */
  ordinal?: number;
  /** Identifier of the card in the collection. */
  cardId?: number | null;
  /** Templates included in this editable note. */
  templates: NoteTemplate[];
  /** Identifier for this editable note. */
  id: number;
  /** Version checked before applying edits to this record. */
  revision: string;
  /** Deck name or path in the collection. */
  deck: string;
  /** Name of the note type used for these fields. */
  noteType: string;
  /** Whether this note type uses cloze deletions. */
  cloze: boolean;
  /** Number of cards associated with this entry. */
  cardCount: number;
  /** Mapping from source positions to destination fields. */
  fields: {
    cloze?: boolean;
    name: string;
    html: string;
    rtl: boolean;
    font?: string;
    size?: number;
    description?: string;
    sticky?: boolean;
    collapsed?: boolean;
    plainText?: boolean;
  }[];
  /** Tags included in this editable note. */
  tags: string[];
}
export interface NoteChanges {
  /** Identifies this command across the host boundary. */
  commandId?: string;
  /** Identifier of the underlying note. */
  noteId: number;
  /** Version checked before applying edits to this record. */
  revision: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Tags attached to the notes. */
  tags: string;
}
export interface NoteModel {
  /** Identifier for this note model. */
  id: number;
  /** Name identifying this note model. */
  name: string;
  /** Whether this note type uses cloze deletions. */
  cloze: boolean;
  /** Whether the note type uses image occlusion. */
  imageOcclusion: boolean;
  /** Field mapping for the source image and masks. */
  occlusionFields?: EditableNote["occlusionFields"];
  /** Note fields in schema order. */
  fields: EditableNote["fields"];
  /** Templates included in this note model. */
  templates: NoteTemplate[];
}
export interface CreationOptions {
  /** Source note and revision to duplicate. */
  copy?: { noteId: number; revision: string; values: string[]; tags: string[] };
  /** Portable note identifier preserved across collections. */
  guid: string;
  /** Identifier of the deck in the collection. */
  deckId: number;
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Decks included in this creation options. */
  decks: { id: number; name: string }[];
  /** Note types available in the collection. */
  models: NoteModel[];
}

export interface NoteEditorCommands {
  /** Request editor duplicates. */
  editorDuplicates: {
    input: { modelId: number; noteId?: number; firstField: string; index: number };
    output: {
      total: number;
      index: number;
      match: {
        id: number;
        decks: string[];
        fields: { name: string; value: string }[];
        tags: string[];
      } | null;
    };
  };
  /** Copy note draft. */
  copyNoteDraft: { input: EditTarget; output: CreationOptions };
  /** Request creation options. */
  creationOptions: { input: Record<string, never>; output: CreationOptions };
  /** Set field pin. */
  setFieldPin: { input: { modelId: number; name: string; pinned: boolean }; output: null };
  /** Create next note. */
  createNextNote: {
    input: NoteEditorCommands["createNote"]["input"];
    output: { guid: string; values: string[]; tags: string[] };
  };
  /** Create note. */
  createNote: {
    input: {
      source?: { noteId: number; revision: string };
      guid: string;
      deckId: number;
      modelId: number;
      names: string[];
      fields: string[];
      tags: string;
    };
    output: null;
  };
  /** Request note image. */
  noteImage: { input: { name: string; data?: string }; output: { name?: string; url?: string } };
  /** Request editable note. */
  editableNote: { input: EditTarget; output: EditableNote };
  /** Save note. */
  saveNote: { input: NoteChanges; output: null };
  /** Save note result. */
  saveNoteResult: { input: NoteChanges & { commandId: string }; output: boolean };
  /** Request card fields. */
  cardFields: { input: { cardId: number }; output: CardFields };
  /** Edit card. */
  editCard: { input: { cardId: number }; output: null };
}
