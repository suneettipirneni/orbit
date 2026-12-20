import type { StudySetEntry } from "../study-sets/use-study-sets";
import type { MediaCheck } from "@orbit/contracts";
export type Screen =
  | "Note types"
  | "Deck library"
  | "Card browser"
  | "Study sets"
  | "Time Machine"
  | "Collection media"
  | "Statistics"
  | "Deck builder"
  | "Import"
  | "Settings"
  | "Sync"
  | "Backups"
  | "Collection tools";
export interface Navigation {
  /** Active workspace destination. */
  screen: Screen;
  /** Results of the latest media check. */
  mediaReport?: MediaCheck;
  /** Identifier of the filtered deck. */
  filteredDeckId?: number;
  /** Current selection in the navigation. */
  selected?: number;
  /** Identifier of the history set. */
  historySetId?: string;
  /** Study set used to scope the current search. */
  studySet?: StudySetEntry;
  /** Query to apply when opening the card browser. */
  cardQuery?: string;
  /** State used to restore a previous browser visit. */
  browserVisit?: number;
  /** Whether the browser lists cards or notes. */
  browserMode?: "cards" | "notes";
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Whether the details panel is visible. */
  detailsOpen: boolean;
  /** Whether creation is in progress. */
  creating: boolean;
  /** Whether the field manager is open. */
  managingFields?: boolean;
  /** Whether card details are visible. */
  cardInfo?: boolean;
  /** Whether the saved searches panel is visible. */
  searchesOpen?: boolean;
}
export type NavigationAction =
  | {
      type: "navigate";
      screen: Screen;
      historySetId?: string;
      studySet?: StudySetEntry;
      cardQuery?: string;
      browserMode?: "cards" | "notes";
    }
  | { type: "mediaChecked"; report: MediaCheck }
  | { type: "fields"; open: boolean }
  | { type: "builder"; id?: number }
  | { type: "savedSearches"; open: boolean }
  | { type: "cardInfo"; open: boolean }
  | { type: "selectDeck"; id: number }
  | { type: "resize"; wide: boolean }
  | { type: "details"; open: boolean }
  | { type: "create"; open: boolean }
  | { type: "created"; id: number };

export const wideQuery = "(min-width: 1200px)";
export function initialNavigation(): Navigation {
  const wide = window.matchMedia(wideQuery).matches;
  return { screen: "Deck library", wide, detailsOpen: false, creating: false };
}
export function navigate(state: Navigation, action: NavigationAction): Navigation {
  switch (action.type) {
    case "fields":
      return { ...state, managingFields: action.open };
    case "mediaChecked":
      return {
        ...state,
        screen: "Collection tools",
        mediaReport: action.report,
        detailsOpen: false,
        cardInfo: false,
        searchesOpen: false,
      };
    case "builder":
      return {
        ...state,
        screen: "Deck builder",
        creating: false,
        cardInfo: false,
        searchesOpen: false,
        filteredDeckId: action.id,
      };
    case "savedSearches":
      return {
        ...state,
        screen: "Card browser",
        studySet: state.screen === "Card browser" ? state.studySet : undefined,
        cardQuery: state.screen === "Card browser" ? state.cardQuery : undefined,
        cardInfo: false,
        searchesOpen: action.open,
      };
    case "cardInfo":
      return { ...state, cardInfo: action.open, searchesOpen: false, detailsOpen: true };
    case "navigate":
      return state.screen === action.screen && action.cardQuery === undefined
        ? state.cardInfo || state.searchesOpen
          ? { ...state, cardInfo: false, searchesOpen: false, detailsOpen: true }
          : state
        : {
            ...state,
            screen: action.screen,
            mediaReport: undefined,
            cardInfo: false,
            searchesOpen: false,
            browserVisit: (state.browserVisit ?? 0) + 1,
            historySetId: action.historySetId,
            studySet: action.studySet,
            cardQuery: action.cardQuery,
            browserMode: action.browserMode,
            detailsOpen:
              state.wide && (action.screen !== "Deck library" || state.selected !== undefined),
          };
    case "resize":
      return {
        ...state,
        wide: action.wide,
        detailsOpen:
          action.wide && (state.screen !== "Deck library" || state.selected !== undefined),
      };
    case "details":
      return { ...state, detailsOpen: action.open };
    case "selectDeck":
      return { ...state, selected: action.id, detailsOpen: true };
    case "create":
      return { ...state, creating: action.open };
    case "created":
      return {
        ...state,
        screen: "Deck library",
        cardInfo: false,
        searchesOpen: false,
        selected: action.id,
        creating: false,
        detailsOpen: state.wide,
      };
  }
}
