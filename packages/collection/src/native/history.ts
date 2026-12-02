import { randomUUID } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
export function collectionHistory(core: CoreCollection, notify: (event: string) => void) {
  const state = () =>
    core.invoke<{ undo: string; redo: string; lastStep: number }>("GetUndoStatus");
  let previous = "";
  let ticket = "";
  function update() {
    const status = state();
    const signature = JSON.stringify(status);
    if (previous === signature) return false;
    previous = signature;
    ticket = randomUUID().replaceAll("-", "");
    notify(
      "history " +
        JSON.stringify({
          ticket,
          undo: status.undo ? "Undo " + status.undo : null,
          redo: status.redo ? "Redo " + status.redo : null,
        }),
    );
    return true;
  }
  function apply(input: Commands["applyCollectionHistory"]["input"]) {
    update();
    if (input.ticket !== ticket || !state()[input.direction])
      throw Error("Collection history changed. Choose the current menu action.");
    core.invoke(input.direction === "undo" ? "Undo" : "Redo");
    return null;
  }
  return { update, apply };
}
