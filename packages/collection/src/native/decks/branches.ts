import type { CoreCollection } from "@orbit/anki-core";
export function regularDeckNames(core: CoreCollection) {
  return core.invoke<{ entries: { id: string; name: string }[] }>("GetDeckNames", {
    includeFiltered: false,
  }).entries;
}
export function deckNames(core: CoreCollection, includeFiltered = true) {
  return core
    .invoke<{ entries: { id: string; name: string }[] }>("GetDeckNames", { includeFiltered })
    .entries.map(({ id, name }) => ({ id: Number(id), path: name }));
}
export function branch(core: CoreCollection, id: number) {
  const deck = core.invoke<{ name: string; filtered?: object }>("GetDeck", { did: id });
  const children = deckNames(core)
    .filter((d) => d.path.startsWith(deck.name + "::"))
    .sort((a, b) => a.path.localeCompare(b.path));
  return { id, path: deck.name, filtered: !!deck.filtered, children };
}
