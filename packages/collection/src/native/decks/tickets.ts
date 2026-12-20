import { randomUUID } from "node:crypto";
import type { CoreCollection } from "@orbit/anki.js";
export function ticketBook<T>(label: string) {
  const entries = new Map<string, T>();
  return {
    issue(value: T) {
      const id = randomUUID().replaceAll("-", "");
      entries.set(id, value);
      if (entries.size > 32) entries.delete(entries.keys().next().value!);
      return id;
    },
    find: (id: string) => entries.get(id),
    get(id: string) {
      const v = entries.get(id);
      if (!v) throw Error("Reopen " + label + " for the current collection.");
      return v;
    },
  };
}
export interface Applied {
  /** Position within the current sequence. */
  step?: number;
  /** Whether the change has been reversed. */
  undone?: boolean;
}
export function undoStatus(core: CoreCollection) {
  return core.invoke<{ lastStep: number; undo: string }>("GetUndoStatus");
}
export function canUndo(core: CoreCollection, batch: Applied) {
  const status = undoStatus(core);
  return !!status.undo && !batch.undone && batch.step === status.lastStep;
}
export function undo(core: CoreCollection, batch: Applied) {
  if (batch.undone) return null;
  if (!canUndo(core, batch)) throw Error("The collection has a newer undo step.");
  core.invoke("Undo");
  batch.undone = true;
  return null;
}
