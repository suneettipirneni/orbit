import type { DeckArt } from "./deck-art.ts";
import type { StudyPreferences } from "./study-preferences.ts";
import type { WebStudy } from "./study-review.ts";
import type {
  FilteredOptions,
  FilteredDraft,
  FilteredPreview,
  StudyClock,
} from "./filtered-deck.ts";
import type { SavedSearch } from "./saved-search.ts";
import type { CardInfo } from "./card-info.ts";
import type { ReviewEditTarget } from "./note-editor.ts";

export type ReviewCardPosition = "current" | "previous";

export interface DeckRow {
  id: number;
  name: string;
  depth: number;
  parentId: number | null;
  new: number;
  learning: number;
  review: number;
  total: number;
  filtered: boolean;
}

export interface Library {
  /** Identity of the whole collection's history and forecast, independent of deck names. */
  outlookRevision?: string;
  /** Next study-day boundary, as Unix seconds from the active scheduler. */
  nextDayAt: number;
  savedSearches: SavedSearch[];
  flagLabels: Record<string, string>;
  profile: string;
  pinnedDecks: number[];
  deckCovers?: [path: string, art: DeckArt][];
  sidebarCollapsed: boolean;
  decks: DeckRow[];
  reviewed: number;
  reviewMinutes: number;
}

export const nativeActions = [
  "addNote",
  "browser",
  "statistics",
  "import",
  "export",
  "sync",
  "settings",
  "options",
  "study",
  "profiles",
  "advanced",
] as const;
export type NativeAction = (typeof nativeActions)[number];

export interface CollectionHistoryState {
  ticket: string;
  undo: string | null;
  redo: string | null;
}
export interface ReviewSummary {
  retainedAnswers?: number;
  endedEarly: boolean;
  id: string;
  deck: string;
  ratings: [number, number, number, number];
  elapsedSeconds: number;
  uniqueCards: number;
  canUndo: boolean;
}

export interface WorkspaceCommands {
  cardNetworkSettings: {
    input: Record<string, never>;
    output: { profile: string; domains: string[] };
  };
  saveCardNetworkSettings: {
    input: { profile: string; previous: string[]; domains: string[] };
    output: null;
  };
  customScheduling: { input: Record<string, never>; output: { source: string } };
  saveCustomScheduling: {
    input: { profile: string; previous: string; source: string };
    output: null;
  };
  studyPreferences: { input: Record<string, never>; output: StudyPreferences };
  saveStudyPreferences: {
    input: { profile: string; previous: StudyPreferences; settings: StudyPreferences };
    output: null;
  };
  filteredOptions: { input: { deckId: number }; output: FilteredOptions };
  previewFilter: { input: FilteredDraft; output: FilteredPreview };
  buildFilter: { input: FilteredDraft; output: { id: number } };
  manageFilter: { input: { deckId: number; action: "rebuild" | "empty" }; output: null };
  quitWorkspace: { input: Record<string, never>; output: null };
  applyCollectionHistory: { input: { ticket: string; direction: "undo" | "redo" }; output: null };
  reviewSummary: { input: { id?: string }; output: ReviewSummary };
  endStudySession: { input: { id: string }; output: null };
  editReviewNote: { input: { id: string }; output: null };
  returnToReview: { input: ReviewEditTarget; output: null };
  reviewSummaryAction: {
    input:
      | { id: string; action: "close" | "undo" | "resume" }
      | { id: string; action: "browse"; rating?: number };
    output: WebStudy | { query: string } | null;
  };
  collectionReadContext: {
    input: {
      includeRevision?: true;
      includeDeckLabel?: true;
      includePreviousNotes?: true;
      includeClock?: true;
      includeStudyTiming?: true;
    };
    output: {
      databasePath: string;
      collectionId: string;
      revision?: number;
      missingDeck?: string;
      previousNotes?: Record<string, string>;
      clock?: StudyClock;
      studyTiming?: { today: number; cutoff: number };
    };
  };
  noteMediaContext: {
    input: Record<string, never>;
    output: {
      directory: string;
      collectionId: string;
      profile: string;
      /** The collection owner decides how new attachment references are allocated. */
      naming?: "anki" | "content";
    };
  };
  reviewCardInfo: { input: { position: ReviewCardPosition }; output: CardInfo | null };
  library: { input: Record<string, never>; output: Library };
  deckCovers: { input: Record<string, never>; output: [path: string, art: DeckArt][] };
  setDeckCover: { input: { deckId: number; art: DeckArt | null }; output: null };
  pinDeck: { input: { deckId: number; pinned: boolean }; output: null };
  setSidebar: { input: { collapsed: boolean }; output: null };
  createDeck: { input: { name: string; art?: DeckArt }; output: { id: number } };
  native: { input: { action: NativeAction; deckId?: number; modelId?: number }; output: null };
}
