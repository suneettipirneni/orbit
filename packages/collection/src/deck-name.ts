import type { CoreCollection } from "@orbit/anki.js";
import { hasEmptyDeckPart } from "@orbit/contracts";

// Anki owns name comparison. An edited filtered deck can keep its own name.
export function availableDeckName(core: CoreCollection, input: string, editingId?: number) {
  const name = input.trim();
  if ([...name].length > 256 || hasEmptyDeckPart(name)) throw Error("Enter a valid deck name.");
  try {
    const { did } = core.invoke<{ did: string }>("GetDeckIdByName", { val: name });
    if (Number(did) !== editingId) throw Error("A deck with that name already exists.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ANKI_NOT_FOUND_ERROR") throw error;
  }
  return name;
}
