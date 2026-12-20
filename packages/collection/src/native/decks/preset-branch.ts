import { isSubdeck } from "@orbit/contracts";
import type { CoreCollection } from "@orbit/anki.js";
import { regularDeckNames } from "./branches.ts";
interface Deck {
  /** Name identifying this deck. */
  name: string;
  /** Settings specific to a regular deck. */
  normal?: Record<string, unknown>;
}
export function presetBranch(core: CoreCollection, deckId: number) {
  const parent = core.invoke<Deck>("GetDeck", { did: deckId });
  const children = regularDeckNames(core)
    .filter((deck) => isSubdeck(deck.name, parent.name))
    .map((deck) => {
      const child = core.invoke<Deck>("GetDeck", { did: deck.id });
      return { id: deck.id, name: child.name, normal: child.normal };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  return { parent: { name: parent.name, normal: parent.normal }, children };
}
