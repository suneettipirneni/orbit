export interface DeckOrganization {
  ticket: string;
  path: string;
  name: string;
  parentId: number | null;
  parents: { id: number; path: string }[];
  descendants: { id: number; path: string }[];
}
export interface DeckDeletion {
  ticket: string;
  path: string;
  subdecks: string[];
  deletedCards: number;
  deletedNotes: number;
  returnedCards: number;
  lentCards: number;
  filtered: boolean;
  resetsDefault: boolean;
}
export interface DeckOrganizationCommands {
  previewMoveDeckBranches: {
    input: { deckIds: number[]; parentId: number | null };
    output: { ticket: string; paths: string[] };
  };
  moveDeckBranches: { input: { ticket: string }; output: { paths: string[]; canUndo: boolean } };
  undoMoveDeckBranches: { input: { ticket: string }; output: void };
  previewDeleteDeck: { input: { deckId: number }; output: DeckDeletion };
  deleteDeck: { input: { ticket: string }; output: { canUndo: boolean } };
  undoDeleteDeck: { input: { ticket: string }; output: void };
  organizeDeckOptions: { input: { deckId: number }; output: DeckOrganization };
  organizeDeck: {
    input: { ticket: string; name: string; parentId: number | null; parentPath: string };
    output: { path: string; canUndo: boolean };
  };
  organizeDeckResult: {
    input: DeckOrganizationCommands["organizeDeck"]["input"];
    output: DeckOrganizationCommands["organizeDeck"]["output"] | null;
  };
  undoOrganizeDeck: { input: { ticket: string }; output: void };
}
