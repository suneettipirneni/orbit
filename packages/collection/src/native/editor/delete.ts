import type { CoreCollection } from "@orbit/anki.js";
import type { Commands } from "@orbit/contracts";
import { chars, line, pageRecords } from "../browser/records.ts";
import { noteSelectionSnapshot, selectedNotes } from "./selection.ts";
import {
  currentUndo,
  operationTickets,
  undoStatus,
  undoTicket,
  type UndoReceipt,
} from "./tickets.ts";

interface Selection extends UndoReceipt {
  /** Identifiers included in this selection. */
  ids: number[];
  /** Content fingerprint used to detect changes. */
  digest: string;
}

export function deletionCommands(core: CoreCollection) {
  const selections = operationTickets<Selection>("Delete notes");
  return {
    previewDeleteNotes({ mode, ids }: Commands["previewDeleteNotes"]["input"]) {
      const noteIds = selectedNotes(core, mode, ids);
      const snapshot = noteSelectionSnapshot(core, noteIds);
      const records = pageRecords(core);
      const sample = noteIds.slice(0, 12).map((id) => {
        const note = records.note(id),
          model = records.model(note.notetypeId);
        const title =
          chars(line(core, note.fields[model.config.sortFieldIdx]), 300) || "Empty sort field";
        return { id, title, type: model.name, cards: snapshot.byNote.get(id) ?? 0 };
      });
      return {
        ticket: selections.issue({ ids: noteIds, digest: snapshot.digest }),
        notes: noteIds.length,
        cards: snapshot.cards,
        siblings: mode === "cards" ? snapshot.cards - new Set(ids).size : 0,
        sample,
      };
    },
    deleteNotes({ ticket }: Commands["deleteNotes"]["input"]) {
      const selection = selections.get(ticket);
      if (selection.undone) throw Error("Deletion was undone. Review the selection again.");
      if (!selection.undoStatus) {
        if (noteSelectionSnapshot(core, selection.ids).digest !== selection.digest)
          throw Error("The notes or their cards changed. Reopen Delete notes to review them.");
        core.invoke("RemoveNotes", { noteIds: selection.ids });
        selection.undoStatus = undoStatus(core);
      }
      return { canUndo: currentUndo(core, selection) };
    },
    undoDeleteNotes: ({ ticket }: Commands["undoDeleteNotes"]["input"]) =>
      undoTicket(core, selections.get(ticket)),
  };
}
