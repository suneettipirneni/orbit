import { useButtonAction } from "@orbit/react-hooks";
import { useOptimistic, useReducer } from "react";
import type { EditableNote } from "@orbit/contracts";
import { request } from "../../lib/api";
import type { EntryControls } from "./entry-session";
import type { Destination } from "./editor-context";
import { initialDraft, reduceDraft } from "./draft";

export function useNoteDraft({
  note,
  entry,
  destination,
  hasOtherDrafts,
  close,
  saved,
}: {
  note: EditableNote;
  entry?: EntryControls;
  destination?: Destination;
  hasOtherDrafts?: boolean;
  close: () => void;
  saved: () => void;
}) {
  const [draft, dispatch] = useReducer(reduceDraft, note, initialDraft);
  const dirty =
    draft.tags.trim() !== (entry?.baseline.tags ?? note.tags.join(" ")) ||
    note.fields.some((f, i) => (entry?.baseline.values[i] ?? f.html) !== draft.values[i]);
  const { pending, run } = useButtonAction();
  const [pinning, showPinning] = useOptimistic(false);
  const busy = pending || draft.uploading;
  function cancel() {
    if (busy) return;
    if (dirty || hasOtherDrafts) dispatch({ type: "discard", confirm: true });
    else close();
  }
  const ready = note.occlusionFields
    ? !!draft.values[note.occlusionFields.image]?.trim() &&
      /\{\{c[1-9]\d*(?:,\d+)*::image-occlusion:/.test(
        draft.values[note.occlusionFields.masks] ?? "",
      )
    : !!draft.values[0]?.trim();
  async function save() {
    if ((destination ? !ready : !dirty) || draft.uploading || draft.discarding) return;
    return run(async (signal) => {
      dispatch({ type: "save" });
      try {
        if (destination && entry) {
          const payload = {
            source:
              entry.copying && note.occlusionFields && destination.options.copy
                ? {
                    noteId: destination.options.copy.noteId,
                    revision: destination.options.copy.revision,
                  }
                : undefined,
            guid: entry.guid,
            deckId: destination.deckId,
            modelId: destination.modelId,
            names: note.fields.map((f) => f.name),
            fields: draft.values,
            tags: draft.tags.trim(),
          };
          if (entry.keepAdding) {
            entry.continued(await request("createNextNote", payload, signal));
            return;
          }
          await request("createNote", payload, signal);
        } else
          await request(
            "saveNote",
            {
              noteId: note.id,
              revision: note.revision,
              fields: draft.values,
              tags: draft.tags.trim(),
            },
            signal,
          );
        saved();
      } catch (error) {
        dispatch({
          type: "failed",
          message: error instanceof Error ? error.message : "Could not save note.",
        });
      }
    });
  }
  async function pin(name: string, pinned: boolean) {
    if (!entry || draft.uploading) return;
    return run(async (signal) => {
      showPinning(true);
      try {
        await entry.pin(name, pinned, signal);
      } catch (e) {
        dispatch({ type: "failed", message: (e as Error).message });
      }
    });
  }
  return {
    draft: { ...draft, saving: pending && !pinning, pinning },
    dispatch,
    busy,
    dirty,
    ready,
    cancel,
    save,
    pin,
  };
}
