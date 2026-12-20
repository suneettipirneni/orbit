export interface DeckOrganization {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Full deck path, including parent names. */
  path: string;
  /** Name identifying this deck organization. */
  name: string;
  /** Identifier of the immediate parent deck. */
  parentId: number | null;
  /** Available parent decks. */
  parents: { id: number; path: string }[];
  /** Child decks at every level below the selected deck. */
  descendants: { id: number; path: string }[];
}
export interface DeckDeletion {
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Full deck path, including parent names. */
  path: string;
  /** Subdecks included in this deck deletion. */
  subdecks: string[];
  /** Cards removed by the proposed deletion. */
  deletedCards: number;
  /** Notes left without cards by the deletion. */
  deletedNotes: number;
  /** Cards that will return to their home deck. */
  returnedCards: number;
  /** Cards temporarily studying in a filtered deck. */
  lentCards: number;
  /** Whether the deck is populated by a search. */
  filtered: boolean;
  /** Whether deletion resets the default deck. */
  resetsDefault: boolean;
}
export interface DeckOrganizationCommands {
  /** Preview move deck branches. */
  previewMoveDeckBranches: {
    input: { deckIds: number[]; parentId: number | null };
    output: { ticket: string; paths: string[] };
  };
  /** Move deck branches. */
  moveDeckBranches: { input: { ticket: string }; output: { paths: string[]; canUndo: boolean } };
  /** Undo move deck branches. */
  undoMoveDeckBranches: { input: { ticket: string }; output: void };
  /** Preview delete deck. */
  previewDeleteDeck: { input: { deckId: number }; output: DeckDeletion };
  /** Delete deck. */
  deleteDeck: { input: { ticket: string }; output: { canUndo: boolean } };
  /** Undo delete deck. */
  undoDeleteDeck: { input: { ticket: string }; output: void };
  /** Organize deck options. */
  organizeDeckOptions: { input: { deckId: number }; output: DeckOrganization };
  /** Organize deck. */
  organizeDeck: {
    input: { ticket: string; name: string; parentId: number | null; parentPath: string };
    output: { path: string; canUndo: boolean };
  };
  /** Organize deck result. */
  organizeDeckResult: {
    input: DeckOrganizationCommands["organizeDeck"]["input"];
    output: DeckOrganizationCommands["organizeDeck"]["output"] | null;
  };
  /** Undo organize deck. */
  undoOrganizeDeck: { input: { ticket: string }; output: void };
}
