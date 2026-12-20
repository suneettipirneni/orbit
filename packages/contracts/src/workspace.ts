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
  /** Unique deck identifier in this collection. */
  id: number;
  /** Deck name as returned by the collection. */
  name: string;
  /** Nesting level in the deck tree. */
  depth: number;
  /** Parent deck identifier, or null at the root. */
  parentId: number | null;
  /** New cards available for study. */
  new: number;
  /** Cards due in learning or relearning. */
  learning: number;
  /** Number of review cards due. */
  review: number;
  /** Combined number of cards available for study. */
  total: number;
  /** Whether the deck is populated by a search. */
  filtered: boolean;
}

export interface Library {
  /** Identity of the whole collection's history and forecast, independent of deck names. */
  outlookRevision?: string;
  /** Next study-day boundary, as Unix seconds from the active scheduler. */
  nextDayAt: number;
  /** Named searches available in this profile. */
  savedSearches: SavedSearch[];
  /** Display names for card flags. */
  flagLabels: Record<string, string>;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Decks pinned in the library. */
  pinnedDecks: number[];
  /** Artwork indexed by deck path. */
  deckCovers?: [path: string, art: DeckArt][];
  /** Whether the workspace sidebar is folded away. */
  sidebarCollapsed: boolean;
  /** Decks included in this library. */
  decks: DeckRow[];
  /** Number of answers recorded for the study day. */
  reviewed: number;
  /** Time spent reviewing in minutes. */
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
  /** Opaque handle tying the request to its prepared state. */
  ticket: string;
  /** Operation available to undo. */
  undo: string | null;
  /** Operation available to redo. */
  redo: string | null;
}
export interface ReviewSummary {
  /** Answers retained for comparison after synchronization. */
  retainedAnswers?: number;
  /** Whether the session stopped before completing its queue. */
  endedEarly: boolean;
  /** Identifier for this review summary. */
  id: string;
  /** Deck name or path in the collection. */
  deck: string;
  /** Answer counts by grade. */
  ratings: [number, number, number, number];
  /** Elapsed review time in seconds. */
  elapsedSeconds: number;
  /** Distinct cards answered in this session. */
  uniqueCards: number;
  /** Whether this change can still be reversed. */
  canUndo: boolean;
}

export interface WorkspaceCommands {
  /** Request card network settings. */
  cardNetworkSettings: {
    input: Record<string, never>;
    output: { profile: string; domains: string[] };
  };
  /** Save card network settings. */
  saveCardNetworkSettings: {
    input: { profile: string; previous: string[]; domains: string[] };
    output: null;
  };
  /** Request custom scheduling. */
  customScheduling: { input: Record<string, never>; output: { source: string } };
  /** Save custom scheduling. */
  saveCustomScheduling: {
    input: { profile: string; previous: string; source: string };
    output: null;
  };
  /** Request study preferences. */
  studyPreferences: { input: Record<string, never>; output: StudyPreferences };
  /** Save study preferences. */
  saveStudyPreferences: {
    input: { profile: string; previous: StudyPreferences; settings: StudyPreferences };
    output: null;
  };
  /** Request filtered options. */
  filteredOptions: { input: { deckId: number }; output: FilteredOptions };
  /** Preview filter. */
  previewFilter: { input: FilteredDraft; output: FilteredPreview };
  /** Build filter. */
  buildFilter: { input: FilteredDraft; output: { id: number } };
  /** Request manage filter. */
  manageFilter: { input: { deckId: number; action: "rebuild" | "empty" }; output: null };
  /** Request quit workspace. */
  quitWorkspace: { input: Record<string, never>; output: null };
  /** Apply collection history. */
  applyCollectionHistory: { input: { ticket: string; direction: "undo" | "redo" }; output: null };
  /** Request review summary. */
  reviewSummary: { input: { id?: string }; output: ReviewSummary };
  /** End study session. */
  endStudySession: { input: { id: string }; output: null };
  /** Edit review note. */
  editReviewNote: { input: { id: string }; output: null };
  /** Return to review. */
  returnToReview: { input: ReviewEditTarget; output: null };
  /** Request review summary action. */
  reviewSummaryAction: {
    input:
      | { id: string; action: "close" | "undo" | "resume" }
      | { id: string; action: "browse"; rating?: number };
    output: WebStudy | { query: string } | null;
  };
  /** Request collection read context. */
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
  /** Request note media context. */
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
  /** Request review card info. */
  reviewCardInfo: { input: { position: ReviewCardPosition }; output: CardInfo | null };
  /** Request library. */
  library: { input: Record<string, never>; output: Library };
  /** Request deck covers. */
  deckCovers: { input: Record<string, never>; output: [path: string, art: DeckArt][] };
  /** Set deck cover. */
  setDeckCover: { input: { deckId: number; art: DeckArt | null }; output: null };
  /** Request pin deck. */
  pinDeck: { input: { deckId: number; pinned: boolean }; output: null };
  /** Set sidebar. */
  setSidebar: { input: { collapsed: boolean }; output: null };
  /** Create deck. */
  createDeck: { input: { name: string; art?: DeckArt }; output: { id: number } };
  /** Request native. */
  native: { input: { action: NativeAction; deckId?: number; modelId?: number }; output: null };
}
