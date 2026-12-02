import { useEffect, useState } from "react";
import type {
  CreationOptions,
  EditableNote,
  NoteEditorTarget,
  NoteTemplate,
} from "@orbit/contracts";
import { request } from "../../lib/api";
type Load = { note?: EditableNote; options?: CreationOptions; error?: string };
export function useEditableNote(target?: NoteEditorTarget) {
  const [result, setResult] = useState<Load>({});
  useEffect(() => {
    let current = true;
    const fetch =
      target === undefined
        ? request("creationOptions", {}).then((options) => ({ options }))
        : "copy" in target
          ? request("copyNoteDraft", target.copy).then((options) => ({ options }))
          : request("editableNote", target).then((note) => ({ note }));
    fetch.then(
      (value) => {
        if (current) setResult(value);
      },
      (error: Error) => {
        if (current) setResult({ error: error.message });
      },
    );
    return () => {
      current = false;
    };
  }, [target]);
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
      setResult((prev) => ({ ...prev, error: (e as Error).message }));
    }
  }
  return { ...result, templatesSaved };
}
