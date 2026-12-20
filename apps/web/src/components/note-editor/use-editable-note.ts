import { useState } from "react";
import type {
  CreationOptions,
  EditableNote,
  NoteEditorTarget,
  NoteTemplate,
} from "@orbit/contracts";
import { request } from "../../lib/api";
type Load = { note?: EditableNote; options?: CreationOptions; error?: string };
export async function loadEditableNote(
  target: NoteEditorTarget | undefined,
  signal: AbortSignal,
): Promise<Load> {
  if (!target) return { options: await request("creationOptions", {}, signal) };
  if ("copy" in target) return { options: await request("copyNoteDraft", target.copy, signal) };
  return { note: await request("editableNote", target, signal) };
}
export function useEditableNote(initial: Load) {
  const [result, setResult] = useState(initial);
  async function templatesSaved(modelId: number, templates: NoteTemplate[]) {
    const edited = result.note;
    setResult((prev) => {
      if (prev.options)
        return {
          ...prev,
          options: {
            ...prev.options,
            models: prev.options.models.map((m) => (m.id === modelId ? { ...m, templates } : m)),
          },
        };
      if (prev.note?.modelId === modelId) return { ...prev, note: { ...prev.note, templates } };
      return prev;
    });
    if (!edited) return;
    try {
      const { cards } = await request("noteDetails", { noteId: edited.id });
      const card = cards.find((c) => c.id === edited.cardId) ?? cards[0];
      const ordinal = edited.cloze
        ? edited.ordinal
        : templates.findIndex((t) => t.name === card?.template);
      setResult((prev) =>
        prev.note?.id === edited.id
          ? {
              ...prev,
              note: {
                ...prev.note,
                cardCount: cards.length,
                cardId: card?.id,
                ordinal: Math.max(0, ordinal ?? 0),
              },
            }
          : prev,
      );
    } catch (e) {
      const error = (e as Error).message;
      setResult((prev) => ({ ...prev, error }));
    }
  }
  return { ...result, templatesSaved };
}
