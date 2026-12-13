import type { RenderedFace } from "@orbit/anki-renderer/types";
import type { NoteTemplate } from "./index";
export interface LayoutSource {
  css: string;
  templates: NoteTemplate[];
}
export interface TemplateLayout extends LayoutSource {
  revision: string;
  fields: string[];
  notes: number;
  cloze: boolean;
  cardCounts: number[];
}
export interface LayoutChange extends LayoutSource {
  templateOrder?: (number | null)[];
  confirmedRemovalCounts?: number[];
  modelId: number;
  revision: string;
}
export interface LayoutPreview extends LayoutChange {
  index: number;
  ordinal: number;
  side: "question" | "answer";
  values: string[];
  tags: string;
  noteId: number;
  typedAnswer: string;
}
export interface LayoutFace extends RenderedFace {
  deletions: number[];
  ordinal: number;
}
export interface LayoutCommands {
  regularDeckNames: { input: Record<string, never>; output: { id: string; name: string }[] };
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
  templateFrame: { input: Record<string, never>; output: string };
  templateLayout: { input: { modelId: number }; output: TemplateLayout };
  previewLayout: { input: LayoutPreview; output: LayoutFace };
  saveLayout: { input: LayoutChange; output: void };
}
