import { randomBytes } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";

type Status = { undo: string; redo: string; lastStep: number };

export interface UndoReceipt {
  /** State of the collection's undo history. */
  undoStatus?: Status;
  /** Whether the change has been reversed. */
  undone?: boolean;
}

export function undoStatus(core: CoreCollection) {
  return core.invoke<Status>("GetUndoStatus");
}

export function currentUndo(core: CoreCollection, entry: UndoReceipt) {
  const expected = entry.undoStatus;
  if (!expected?.undo || entry.undone) return false;
  const actual = undoStatus(core);
  return (
    actual.lastStep === expected.lastStep &&
    actual.undo === expected.undo &&
    actual.redo === expected.redo
  );
}

export function undoTicket(core: CoreCollection, entry: UndoReceipt) {
  if (entry.undone) return null;
  if (!currentUndo(core, entry)) throw Error("The collection has a newer undo step.");
  core.invoke("Undo");
  entry.undone = true;
  return null;
}

/** One cache per operation and collection owner. Reopening a profile invalidates its tickets. */
export function operationTickets<T>(label: string) {
  const entries = new Map<string, T>();
  return {
    issue(value: T) {
      const ticket = randomBytes(16).toString("hex");
      entries.set(ticket, value);
      if (entries.size > 32) entries.delete(entries.keys().next().value!);
      return ticket;
    },
    get(ticket: string): T {
      const entry = entries.get(ticket);
      if (!entry) throw Error("Reopen " + label + " for the current collection.");
      return entry;
    },
  };
}
