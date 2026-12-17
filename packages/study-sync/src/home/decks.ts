import type { DeckArt, DeckRow } from "@orbit/contracts";

export interface Deck {
  deckId: string;
  name: string;
  children: Deck[];
  art?: DeckArt;
  inheritedArt?: DeckArt;
  newCount: number;
  learnCount: number;
  reviewCount: number;
  totalIncludingChildren: number;
  filtered: boolean;
}

// Scheduler counts at a parent already account for its children and study
// limits. Preserve those values. Only join the user preferences by stable ID.
export function withCovers(
  tree: readonly Deck[],
  covers: Record<string, DeckArt>,
  parent?: DeckArt,
): Deck[] {
  return tree.map((deck) => ({
    ...deck,
    art: covers[deck.deckId],
    ...(parent && { inheritedArt: parent }),
    children: withCovers(deck.children, covers, covers[deck.deckId] ?? parent),
  }));
}

export function workspaceDecks(tree: Deck[]) {
  const decks: DeckRow[] = [];
  const deckCovers: [string, DeckArt][] = [];
  function visit(nodes: Deck[], parentId: number | null, depth: number, prefix = "") {
    for (const node of nodes) {
      const id = Number(node.deckId);
      const path = prefix + node.name;
      if (node.art) deckCovers.push([path, node.art]);
      decks.push({
        id,
        name: node.name,
        depth,
        parentId,
        new: node.newCount,
        learning: node.learnCount,
        review: node.reviewCount,
        total: node.totalIncludingChildren,
        filtered: node.filtered,
      });
      visit(node.children, id, depth + 1, path + "::");
    }
  }
  visit(tree, null, 0);
  return { decks, deckCovers };
}
