import type { RenderedFace } from "@orbit/anki.js/types";
import type { NoteTemplate } from "./index";
export interface LayoutSource {
  /** Styles shared by the card templates. */
  css: string;
  /** Templates included in this layout source. */
  templates: NoteTemplate[];
}
export interface TemplateLayout extends LayoutSource {
  /** Version checked before applying edits to this record. */
  revision: string;
  /** Note fields in schema order. */
  fields: string[];
  /** Number of notes in the current scope. */
  notes: number;
  /** Whether this note type uses cloze deletions. */
  cloze: boolean;
  /** Card totals grouped by category. */
  cardCounts: number[];
}
export interface LayoutChange extends LayoutSource {
  /** Mapping from the edited template order to existing templates. */
  templateOrder?: (number | null)[];
  /** Deletions the user confirmed before applying the schema change. */
  confirmedRemovalCounts?: number[];
  /** Identifier of the Anki note type. */
  modelId: number;
  /** Version checked before applying edits to this record. */
  revision: string;
}
export interface LayoutPreview extends LayoutChange {
  /** Zero-based position in the containing list. */
  index: number;
  /** Zero-based position in Anki's stored order. */
  ordinal: number;
  /** Which side to display. */
  side: "question" | "answer";
  /** Values in display order. */
  values: string[];
  /** Tags attached to the notes. */
  tags: string;
  /** Identifier of the underlying note. */
  noteId: number;
  /** Text entered by the learner for comparison. */
  typedAnswer: string;
}
export interface LayoutFace extends RenderedFace {
  /** Cloze deletions found in the selected note. */
  deletions: number[];
  /** Zero-based position in Anki's stored order. */
  ordinal: number;
}
export interface LayoutCommands {
  /** Request regular deck names. */
  regularDeckNames: { input: Record<string, never>; output: { id: string; name: string }[] };
  /** Preview face. */
  previewFace: {
    input: {
      cardId: number;
      side: "question" | "answer";
      typedAnswer: string;
      includeAnswer?: boolean;
    };
    output: {
      face: RenderedFace;
      answer?: RenderedFace;
      deck: string;
      template: string;
      noteType: string;
      tags: string[];
    };
  };
  /** Request template frame. */
  templateFrame: { input: Record<string, never>; output: string };
  /** Request template layout. */
  templateLayout: { input: { modelId: number }; output: TemplateLayout };
  /** Preview layout. */
  previewLayout: { input: LayoutPreview; output: LayoutFace };
  /** Save layout. */
  saveLayout: { input: LayoutChange; output: void };
}
