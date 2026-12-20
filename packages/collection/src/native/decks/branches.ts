import { isSubdeck } from "@orbit/contracts";
import type { CoreCollection } from "@orbit/anki.js";

function names(core: CoreCollection, includeFiltered: boolean) {
  return core.invoke<{ entries: { id: string; name: string }[] }>("GetDeckNames", {
    includeFiltered,
  }).entries;
}

export function regularDeckNames(core: CoreCollection) {
  return names(core, false);
}

export function deckNames(core: CoreCollection, includeFiltered = true) {
  return names(core, includeFiltered).map(({ id, name }) => ({ id: Number(id), path: name }));
}

export function deckInfo(core: CoreCollection, id: number) {
  const deck = core.invoke<{ name: string; filtered?: object }>("GetDeck", { did: id });
  return { id, path: deck.name, filtered: !!deck.filtered };
}

// Reuse a single name snapshot while planning a multi-deck change. Obtain a
// fresh snapshot for confirmation or after any write.
export function branch(core: CoreCollection, id: number, snapshot = deckNames(core)) {
  const deck = deckInfo(core, id);
  const children = snapshot
    .filter((d) => isSubdeck(d.path, deck.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { ...deck, children };
}
