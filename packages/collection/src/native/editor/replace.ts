import type { CoreCollection } from "@orbit/anki.js";
import type { Commands, Replacement } from "@orbit/contracts";
import { selectedNotes, countExistingNotes } from "./selection.ts";
import {
  currentUndo,
  operationTickets,
  undoStatus,
  undoTicket,
  type UndoReceipt,
} from "./tickets.ts";

interface Scope extends UndoReceipt {
  /** Identifiers included in this selection. */
  ids: number[];
  /** Note fields in schema order. */
  fields: Set<string>;
  /** Selected resolution or action. */
  choice?: string;
  /** Number of items represented by this entry. */
  count: number;
}

export function replacementCommands(core: CoreCollection) {
  const scopes = operationTickets<Scope>("Find and replace");
  return {
    replaceScope({ mode, ids }: Commands["replaceScope"]["input"]) {
      if (mode === "collection" && ids.length)
        throw Error("Choose a selection or the entire collection.");
      const notes =
        mode === "collection"
          ? core.query("SELECT id FROM notes ORDER BY id").map(([id]) => Number(id))
          : selectedNotes(core, mode, ids);
      if (mode === "notes" && countExistingNotes(core, notes) !== notes.length)
        throw Error("The selection changed. Select the notes again.");
      const fields = notes.length
        ? core.invoke<{ fields: string[] }>("FieldNamesForNotes", { nids: notes }).fields
        : [];
      return {
        ticket: scopes.issue({ ids: notes, fields: new Set(fields), count: 0 }),
        notes: notes.length,
        fields,
      };
    },
    replaceNotes(input: Replacement) {
      const { ticket, target, field, search, replacement, regex, matchCase } = input;
      const scope = scopes.get(ticket);
      if (
        !["field", "allFields", "tags"].includes(target) ||
        (target === "field" && !scope.fields.has(field))
      )
        throw Error("Choose a field from these notes.");
      if (!search || !scope.ids.length)
        throw Error("Enter text to find and choose at least one note.");
      const choice = JSON.stringify([target, field, search, replacement, regex, matchCase]);
      if (scope.undone || (scope.choice !== undefined && scope.choice !== choice))
        throw Error("Reopen Find and replace for another edit.");
      if (scope.choice === undefined) {
        if (countExistingNotes(core, scope.ids) !== scope.ids.length)
          throw Error("Some notes no longer exist. Reopen Find and replace.");
        const before = undoStatus(core);
        const args = { search, replacement, regex, matchCase };
        const { count } =
          target === "tags"
            ? core.invoke<{ count: number }>("FindAndReplaceTag", { ...args, noteIds: scope.ids })
            : core.invoke<{ count: number }>("FindAndReplace", {
                ...args,
                nids: scope.ids,
                fieldName: target === "field" ? field : "",
              });
        scope.choice = choice;
        scope.count = count;
        const after = undoStatus(core);
        if (count && after.lastStep !== before.lastStep) scope.undoStatus = after;
      }
      return { count: scope.count, canUndo: currentUndo(core, scope) };
    },
    undoReplaceNotes: ({ ticket }: Commands["undoReplaceNotes"]["input"]) =>
      undoTicket(core, scopes.get(ticket)),
  };
}
