import { joinDeckPath, type DeckArt, type DeckRow } from "@orbit/contracts";

export interface Deck {
  /** Identifier of the deck in the collection. */
  deckId: string;
  /** Name identifying this deck. */
  name: string;
  /** Nested entries belonging to this deck. */
  children: Deck[];
  /** Cover illustration and styling for this deck. */
  art?: DeckArt;
  /** Artwork inherited from the nearest configured ancestor. */
  inheritedArt?: DeckArt;
  /** Number of new cards available to study. */
  newCount: number;
  /** Number of cards in learning steps. */
  learnCount: number;
  /** Number of review cards due. */
  reviewCount: number;
  /** Card count across this deck and all descendants. */
  totalIncludingChildren: number;
  /** Whether the deck is populated by a search. */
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

// Traverse parents before their children. A collapsed row can prune its
// subtree by returning false. Keep native IDs as strings until the web adapter.
export function visitDeckTree(
  tree: readonly Deck[],
  visit: (deck: Deck, path: string, parent: Deck | undefined, depth: number) => boolean | void,
  rootPath = "",
) {
  function walk(
    nodes: readonly Deck[],
    parentPath: string,
    parent: Deck | undefined,
    depth: number,
  ) {
    for (const deck of nodes) {
      const path = joinDeckPath(parentPath, deck.name);
      if (visit(deck, path, parent, depth) !== false && deck.children.length)
        walk(deck.children, path, deck, depth + 1);
    }
  }
  walk(tree, rootPath, undefined, 0);
}

export function workspaceDecks(tree: Deck[]) {
  const decks: DeckRow[] = [];
  const deckCovers: [string, DeckArt][] = [];
  visitDeckTree(tree, (node, path, parent, depth) => {
    if (node.art) deckCovers.push([path, node.art]);
    decks.push({
      id: Number(node.deckId),
      name: node.name,
      depth,
      parentId: parent ? Number(parent.deckId) : null,
      new: node.newCount,
      learning: node.learnCount,
      review: node.reviewCount,
      total: node.totalIncludingChildren,
      filtered: node.filtered,
    });
  });
  return { decks, deckCovers };
}
