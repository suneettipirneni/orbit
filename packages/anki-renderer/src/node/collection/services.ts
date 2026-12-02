import { studyScheduler } from "../study/index.ts";
import type { CoreCollection } from "@orbit/anki-core";
import type { CardSide, NoteType } from "../../types.ts";
import type { NoteDraft, RenderOptions, ImportOptions } from "../collection.ts";
import { renderFace } from "../faces/index.ts";
import { ankiAssetsDirectory } from "../reviewer-assets.ts";
import { createNoteType, listNoteTypes, updateTemplates, type TemplateEdits } from "./notetypes.ts";
import { addNote, draftNote, getNote, updateNote } from "./notes.ts";
import { importDeckPackage } from "./import.ts";

export function collectionServices(core: CoreCollection) {
  function decks() {
    const { entries } = core.invoke<{ entries: { id: string; name: string }[] }>("GetDeckNames", {
      includeFiltered: true,
    });
    return entries.map(({ id, name }) => ({ id: Number(id), name }));
  }
  function search(method: "SearchNotes" | "SearchCards", search: string) {
    return core.invoke<{ ids: string[] }>(method, { search }).ids.map(Number);
  }
  return {
    ...studyScheduler(core),
    open: () => ({ mediaDirectory: core.mediaDirectory, ankiAssetsDirectory }),
    close: () => core.close(),
    decks,
    createDeck(name: string) {
      try {
        return Number(core.invoke<{ did: string }>("GetDeckIdByName", { val: name }).did);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR") throw error;
      }
      const deck = core.invoke<{ name: string }>("NewDeck");
      deck.name = name;
      return Number(core.invoke<{ id: string }>("AddDeck", deck).id);
    },
    noteTypes: () => listNoteTypes(core),
    createNoteType: (spec: Omit<NoteType, "id">) => createNoteType(core, spec),
    updateTemplates: (id: number, edits: TemplateEdits) => updateTemplates(core, id, edits),
    findNotes: (query: string) => search("SearchNotes", query),
    findCards: (query: string) => search("SearchCards", query),
    getNote: (id: number) => getNote(core, id),
    addNote: (draft: NoteDraft & { deckId: number }) => addNote(core, draft),
    updateNote: (id: number, patch: { fields?: Record<string, string>; tags?: string[] }) =>
      updateNote(core, id, patch),
    renderCard: (id: number, side: CardSide, options: RenderOptions = {}) =>
      renderFace(core, { ...options, side, cardId: id }),
    previewNote: (
      draft: NoteDraft,
      side: CardSide,
      options: RenderOptions & { ordinal?: number } = {},
    ) => renderFace(core, { ...options, side, note: draftNote(core, draft) }),
    importPackage: (path: string, options: ImportOptions = {}) =>
      importDeckPackage(core, path, options),
  };
}
export type Services = ReturnType<typeof collectionServices>;
