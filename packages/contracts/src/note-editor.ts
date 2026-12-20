import type { BrowserTemplateSettings } from "@orbit/anki-renderer/types";

export type EditTarget = { cardId: number } | { noteId: number };
export interface ReviewEditTarget {
  sessionId: string;
  cardId: number;
}
export type NoteEditorTarget = EditTarget | { copy: EditTarget };
export interface CardFields {
  dueDate: number | null;
  duePosition: number | null;
  fields: { name: string; value: string }[];
  tags: string[];
}
export interface NoteTemplate {
  targetDeckId?: string | null;
  browser?: BrowserTemplateSettings;
  name: string;
  front: string;
  back: string;
}
export interface EditableNote {
  occlusionFields?: { masks: number; image: number };
  modelId: number;
  ordinal?: number;
  cardId?: number | null;
  templates: NoteTemplate[];
  id: number;
  revision: string;
  deck: string;
  noteType: string;
  cloze: boolean;
  cardCount: number;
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
  tags: string[];
}
export interface NoteChanges {
  commandId?: string;
  noteId: number;
  revision: string;
  fields: string[];
  tags: string;
}
export interface NoteModel {
  id: number;
  name: string;
  cloze: boolean;
  imageOcclusion: boolean;
  occlusionFields?: EditableNote["occlusionFields"];
  fields: EditableNote["fields"];
  templates: NoteTemplate[];
}
export interface CreationOptions {
  copy?: { noteId: number; revision: string; values: string[]; tags: string[] };
  guid: string;
  deckId: number;
  modelId: number;
  decks: { id: number; name: string }[];
  models: NoteModel[];
}

export interface NoteEditorCommands {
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
  copyNoteDraft: { input: EditTarget; output: CreationOptions };
  creationOptions: { input: Record<string, never>; output: CreationOptions };
  setFieldPin: { input: { modelId: number; name: string; pinned: boolean }; output: null };
  createNextNote: {
    input: NoteEditorCommands["createNote"]["input"];
    output: { guid: string; values: string[]; tags: string[] };
  };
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
  noteImage: { input: { name: string; data?: string }; output: { name?: string; url?: string } };
  editableNote: { input: EditTarget; output: EditableNote };
  saveNote: { input: NoteChanges; output: null };
  saveNoteResult: { input: NoteChanges & { commandId: string }; output: boolean };
  cardFields: { input: { cardId: number }; output: CardFields };
  editCard: { input: { cardId: number }; output: null };
}
