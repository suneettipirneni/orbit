import type { ConflictPage } from "./study-conflicts.ts";
import type { ConflictDecision, ConflictReceipt, SyncPage, UploadStatus } from "@orbit/sync-client";
import type { DeckArt } from "./deck-art.ts";
export * from "./deck-art.ts";
export { submitCommand } from "@orbit/sync-client";
import type { BrowserToggle } from "./browser-toggle.ts";
export type { ProfileOperation, ProfileOverview } from "./profiles.ts";
export { validBrowserToggle } from "./browser-toggle.ts";
export type { BrowserToggle } from "./browser-toggle.ts";
import type { SidebarCommands } from "./browser-sidebar.ts";
export * from "./browser-sidebar.ts";
import type { TagCatalogCommands } from "./tag-catalog.ts";
export * from "./tag-catalog.ts";
import type { PresetCommands } from "./presets/index.ts";
export * from "./presets/index.ts";
import type { StudyPreferences } from "./study-preferences";
export * from "./study-preferences.ts";
import type { StudyReviewCommands, WebStudy } from "./study-review";
export type { PreparedStudyTurn, StudyQueueCard, StudyLogEntry } from "./study-review";
import type { ReplaceCommands } from "./note-replace";
export type { Replacement, ReplaceScope } from "./note-replace";
import type { CustomStudyCommands } from "./custom-study";
export * from "./custom-study.ts";
import type { DeckLimitCommands } from "./deck-limits";
export type { DeckLimits, LimitOverrides, LimitPolicies } from "./deck-limits";
export { validLimitPolicies } from "./deck-limits.ts";
import type { DeckOrganizationCommands } from "./deck-organization";
export type { DeckOrganization, DeckDeletion } from "./deck-organization";
import type { TypeChangeCommands } from "./note-type-change";
export type { TypeChangeScope, TypeMapping, TypeConversion } from "./note-type-change";
import type { DeleteCommands } from "./note-deletion";
export type { DeletePreview } from "./note-deletion";
import type { ScheduleCommands } from "./card-schedule";
export type { ScheduleScope, ScheduleChange, ManualRating } from "./card-schedule";
import type { CatalogCommands } from "./type-catalog";
export {
  stockNoteTypes,
  isStockNoteType,
  type StockNoteType,
  type CatalogType,
  type CatalogTemplate,
  type LatexSettings,
} from "./type-catalog.ts";
import type { FieldCommands } from "./note-fields";
export type { FieldChange, FieldDefinition, FieldSettings, SchemaField } from "./note-fields";
import type { LayoutCommands } from "./template-layout";
export type {
  TemplateLayout,
  LayoutSource,
  LayoutChange,
  LayoutPreview,
  LayoutFace,
} from "./template-layout";
import type { MediaCommands } from "./media-library";
export type { MediaKind, MediaFile, MediaUsage } from "./media-library";
import type { ImportCollection, ImportOptions, ImportReport, TextPreview } from "./text-import";
export type {
  ImportCollection,
  TextImportContext,
  ImportOptions,
  ImportReport,
  TextPreview,
} from "./text-import";
import type { ExportRequest, ExportResult } from "./export";
export * from "./time-machine.ts";
import type { TimeMachineCommands } from "./time-machine.ts";
import type { StudySetCommands } from "./study-sets.ts";
export * from "./study-sets.ts";
export * from "./export.ts";
import type {
  FullSyncDirection,
  SyncOverview,
  OrbitSyncStatus,
  SyncActivity,
  SyncSettings,
} from "./sync";
export { validSyncSettings } from "./sync.ts";
export type {
  CollectionTransfer,
  FullSyncDirection,
  SyncOverview,
  SyncActivity,
  SyncSettings,
} from "./sync";
import type {
  MediaCheck,
  EmptyCardReport,
  EmptyCardReceipt,
  DuplicateGroup,
  DatabaseCheck,
} from "./maintenance";
export type {
  MediaCheck,
  EmptyCardGroup,
  EmptyCardReport,
  EmptyCardReceipt,
  DuplicateGroup,
  DatabaseCheck,
} from "./maintenance";
import type { BackupInventory, BackupDetails, BackupSettings } from "./backups";
export * from "./backups.ts";
import type { FilteredOptions, FilteredDraft, FilteredPreview, StudyClock } from "./filtered-deck";
export type {
  FilteredOptions,
  FilterTerm,
  FilteredDraft,
  FilteredPreview,
  FilteredPreviewSource,
  StudyClock,
} from "./filtered-deck";
import type {
  CardDistributions,
  ReviewHour,
  HourlyPeriod,
  StatisticsDays,
  StudyStatistics,
} from "./statistics";
export { hourlyPeriods } from "./statistics.ts";
export type {
  HourlyPeriod,
  ReviewHour,
  CardDistributions,
  GraphCardCounts,
  Histogram,
  StatisticsDays,
  StudyStatistics,
  Ratings,
  StudyDay,
} from "./statistics";
import type { SavedSearch, SavedSearchChange } from "./saved-search";
export type { SavedSearch, SavedSearchChange } from "./saved-search";
import type { CardInfo } from "./card-info";
export type { CardInfo, ReviewEvent } from "./card-info";
export type ReviewCardPosition = "current" | "previous";

import type { DeckPackageOptions, ImportCounts, WorkspacePrompt } from "./deck-package";
export * from "./deck-package.ts";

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

export const cardScopes = ["all", "due", "new", "suspended", "buried", "marked"] as const;
export type CardScope = (typeof cardScopes)[number];
export const cardSortColumns = [
  "due",
  "deck",
  "noteType",
  "template",
  "intervalDays",
  "reviews",
  "lapses",
  "tags",
  "noteFld",
  "noteCrt",
  "cardMod",
  "noteMod",
  "cardEase",
  "originalPosition",
  "difficulty",
  "stability",
  "retrievability",
] as const;
export type CardSortColumn = (typeof cardSortColumns)[number];
export const noteSortColumns = [
  "noteFld",
  "noteType",
  "template",
  "tags",
  "noteCrt",
  "noteMod",
  "cardMod",
  "reviews",
  "lapses",
  "deck",
  "due",
  "cardEase",
  "intervalDays",
  "originalPosition",
] as const satisfies readonly CardSortColumn[];
export type NoteSortColumn = (typeof noteSortColumns)[number];
export type NoteColumnKey =
  | NoteSortColumn
  | "question"
  | "answer"
  | "stability"
  | "difficulty"
  | "retrievability";
export type CardSort = { column: CardSortColumn; direction: "asc" | "desc" };
export interface BrowserCard extends Pick<CardFields, "dueDate" | "duePosition"> {
  id: number;
  noteId: number;
  flag: number;
  tags: string[];
  intervalDays: number;
  reviews: number;
  lapses: number;
  question: string;
  deck: string;
  template: string;
  noteType: string;
  state: string;
}
export interface BrowserNote {
  id: number;
  title: string;
  noteType: string;
  cardCount: number;
  tags: string[];
}
export interface BrowserPage<T> {
  rows: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface PreviewSearch {
  mode?: "cards" | "notes";
  query: string;
  scope: CardScope;
  sort?: CardSort;
  checked?: number[];
}
export interface PreviewCursor {
  token: string;
  index: number;
  total: number;
}
export interface PreviewLocation {
  cardId: number;
  search: PreviewSearch;
}
export interface BrowserTextAppearance {
  fontFamily?: string;
  fontSize?: number;
  sortFieldRtl?: boolean;
}
export interface BrowserCardRow extends BrowserCard {
  appearance?: BrowserTextAppearance;
  answer?: string;
  noteFld: string;
  retrievability: number | null;
}
export interface CardGridRow extends BrowserCardRow {
  cardMod: number;
  noteMod: number;
  cardEase: number | null;
  originalPosition: number | null;
  difficulty: number | null;
  stability: number | null;
}
export type CardGridSourceRow = Pick<
  BrowserCardRow,
  "id" | "question" | "answer" | "noteFld" | "template" | "retrievability" | "appearance"
>;
export type CardGridSource = BrowserPage<CardGridSourceRow> & {
  clock: StudyClock;
  missingDeck: string;
};
export type CardResults = BrowserPage<BrowserCardRow>;
export type CardGridResults = BrowserPage<CardGridRow>;
export interface NoteGridSourceRow extends BrowserNote {
  appearance?: BrowserTextAppearance;
  question?: string;
  answer?: string;
  retrievability?: number | null;
}
export interface NoteGridSource extends BrowserPage<NoteGridSourceRow> {
  today: number;
  now: number;
}
export interface NoteGridRow extends NoteGridSourceRow {
  deck: string;
  due: number | null;
  cardEase: number | null;
  intervalDays: number | null;
  originalPosition: number | null;
  stability: number | null;
  difficulty: number | null;
  noteMod: number;
  cardMod: number | null;
  reviews: number;
  lapses: number;
}
export type NoteGridResults = BrowserPage<NoteGridRow>;
export type NoteResults = BrowserPage<BrowserNote>;
export interface NoteDetails {
  fields: CardFields["fields"];
  tags: string[];
  cards: Omit<BrowserCard, "question" | "noteId" | "dueDate" | "duePosition" | "tags">[];
}
export type EditTarget = { cardId: number } | { noteId: number };
export interface ReviewEditTarget {
  sessionId: string;
  cardId: number;
}
export type NoteEditorTarget = EditTarget | { copy: EditTarget };
export interface CardFields {
  dueDate: number | null;
  duePosition: number | null;
  fields: { name: string; value: string }[];
  tags: string[];
}
export type { BrowserTemplateSettings } from "@orbit/anki-renderer/types";
export interface NoteTemplate {
  targetDeckId?: string | null;
  browser?: import("@orbit/anki-renderer/types").BrowserTemplateSettings;
  name: string;
  front: string;
  back: string;
}
export interface EditableNote {
  occlusionFields?: { masks: number; image: number };
  modelId: number;
  ordinal?: number;
  cardId?: number | null;
  templates: NoteTemplate[];
  id: number;
  revision: string;
  deck: string;
  noteType: string;
  cloze: boolean;
  cardCount: number;
  fields: {
    cloze?: boolean;
    name: string;
    html: string;
    rtl: boolean;
    font?: string;
    size?: number;
    description?: string;
    sticky?: boolean;
    collapsed?: boolean;
    plainText?: boolean;
  }[];
  tags: string[];
}
export interface NoteChanges {
  commandId?: string;
  noteId: number;
  revision: string;
  fields: string[];
  tags: string;
}
export interface NoteModel {
  id: number;
  name: string;
  cloze: boolean;
  imageOcclusion: boolean;
  occlusionFields?: EditableNote["occlusionFields"];
  fields: EditableNote["fields"];
  templates: NoteTemplate[];
}
export interface CreationOptions {
  copy?: { noteId: number; revision: string; values: string[]; tags: string[] };
  guid: string;
  deckId: number;
  modelId: number;
  decks: { id: number; name: string }[];
  models: NoteModel[];
}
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
export interface MoveDestination {
  id: number;
  path: string;
  count: number;
}
export const schedulingActions = ["suspend", "unsuspend", "bury", "unbury"] as const;
export type SchedulingAction = (typeof schedulingActions)[number];
export type CardAction = { action: SchedulingAction } | { action: "flag"; flag: number };
export type TagSelection = { cardIds: number[] } | { noteIds: number[] };
export type TagMode = "add" | "remove";
export interface BatchTagSummary {
  notes: number;
  cards: number;
  tags: { name: string; notes: number }[];
}
export interface Commands
  extends
    StudyReviewCommands,
    CustomStudyCommands,
    DeckOrganizationCommands,
    DeckLimitCommands,
    PresetCommands,
    TagCatalogCommands,
    SidebarCommands,
    ReplaceCommands,
    DeleteCommands,
    TypeChangeCommands,
    ScheduleCommands,
    MediaCommands,
    LayoutCommands,
    FieldCommands,
    StudySetCommands,
    TimeMachineCommands,
    CatalogCommands {
  browserSearchHistory: { input: { profile: string; query?: string }; output: string[] };
  mediaCheck: { input: Record<string, never>; output: MediaCheck };
  trashUnused: { input: { ids: string[] }; output: MediaCheck };
  restoreMediaTrash: { input: Record<string, never>; output: MediaCheck };
  repairDatabase: { input: Record<string, never>; output: DatabaseCheck };
  deleteEmptyCards: { input: { ticket: string; keepNotes: boolean }; output: EmptyCardReceipt };
  undoEmptyCardCleanup: { input: { ticket: string }; output: null };
  importRows: { input: { token: string; group: string; offset: number }; output: string[][] };
  chooseImport: { input: Record<string, never>; output: TextPreview | null };
  parseImport: { input: { token: string; delimiter: number }; output: TextPreview };
  commitImport: { input: { token: string; options: ImportOptions }; output: ImportReport };
  discardImport: { input: { token: string }; output: void };
  exportFile: { input: ExportRequest; output: ExportResult };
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
  checkSyncStatus: {
    input: Record<string, never>;
    output: { status: "Up to date" | "Changes to sync" | "Full sync required"; checked: number };
  };
  syncOverview: { input: Record<string, never>; output: SyncOverview };
  syncActivity: { input: Record<string, never>; output: SyncActivity };
  orbitConflictPage: { input: { before: number | null; cardId?: number }; output: ConflictPage };
  orbitResolveConflict: { input: ConflictDecision; output: ConflictReceipt };
  orbitPause: { input: { paused?: boolean }; output: boolean | null };
  orbitUploadStatus: {
    input: { operationId: string };
    output: UploadStatus | null;
  };
  orbitLocalStatus: {
    input: Record<string, never>;
    output: OrbitSyncStatus | null;
  };
  reviewMediaReady: { input: { names: string[] }; output: boolean };
  orbitMediaConflictPage: {
    input: { before: number | null; name?: string };
    output: {
      entries: { cursor: number; name: string; previous: string | null; incoming: string | null }[];
      next: number | null;
    };
  };
  orbitMediaStatus: {
    input: Record<string, never>;
    output: {
      cursor: number;
      pending: number;
      conflicts: number;
      receiving: number;
      seedRemaining?: number;
    } | null;
  };
  orbitMediaStep: Commands["orbitSyncStep"];
  orbitSyncStep: {
    input: { wait: boolean };
    // Both channels return the same page that the client scheduler consumes.
    // Keeping a second list of fields here can hide a new pause reason.
    output: (SyncPage & { reviewChanged?: boolean }) | null;
  };
  stopMediaSync: { input: { ticket: string }; output: void };
  signInToSync: {
    input: { profile: string; version: string; ticket: string; username: string; password: string };
    output: "signedIn" | "cancelled";
  };
  cancelSyncSignIn: { input: { ticket: string }; output: boolean };
  registerAnkiWeb: { input: Record<string, never>; output: void };
  saveSyncSettings: {
    input: { profile: string; version: string; settings: SyncSettings; fullSync: boolean };
    output: void;
  };
  disconnectSyncAccount: { input: { profile: string; version: string }; output: void };
  emptyCardCheck: { input: Record<string, never>; output: EmptyCardReport };
  checkFields: { input: Record<string, never>; output: string[] };
  findDuplicates: { input: { field: string; query?: string }; output: DuplicateGroup[] };
  listBackups: { input: Record<string, never>; output: BackupInventory };
  createBackup: { input: Record<string, never>; output: boolean };
  saveBackupSettings: {
    input: { profile: string; previous: BackupSettings; settings: BackupSettings };
    output: null;
  };
  backupFolder: { input: Record<string, never>; output: null };
  backupLocation: { input: Record<string, never>; output: ImportCollection & { folder: string } };
  backupSummary: { input: ImportCollection; output: Omit<BackupInventory, "files"> };
  inspectBackup: { input: { id: string }; output: BackupDetails };
  workspacePrompt: {
    input: Record<string, never>;
    output: WorkspacePrompt | null;
  };
  answerWorkspacePrompt: {
    input: {
      ticket: string;
      accepted: boolean;
      options?: DeckPackageOptions;
      direction?: FullSyncDirection;
    };
    output: null;
  };
  restoreBackup: { input: { id: string }; output: { started: boolean } };
  filteredOptions: { input: { deckId: number }; output: FilteredOptions };
  previewFilter: { input: FilteredDraft; output: FilteredPreview };
  buildFilter: { input: FilteredDraft; output: { id: number } };
  manageFilter: { input: { deckId: number; action: "rebuild" | "empty" }; output: null };
  hourlyReviews: { input: { search: string; days: HourlyPeriod }; output: ReviewHour[] };
  distributionCardSearch: {
    input: {
      search: string;
      metric: "ease" | "difficulty" | "retrievability";
      lower: number;
      upper?: number;
    };
    output: string;
  };
  cardDistributions: { input: { search: string }; output: CardDistributions };
  dueForecast: { input: { search: string }; output: import("./statistics.ts").DueForecast };
  setForecastBacklog: { input: { show: boolean }; output: null };
  forecastCardSearch: { input: { search: string; lower: number; upper: number }; output: string };
  setGraphInactivePreference: { input: { separate: boolean }; output: null };
  statisticsCards: {
    input: { startMs: number; endMs: number; deckId?: number; rating?: number };
    output: string;
  };
  statistics: {
    input: { days: StatisticsDays; deckId?: number; includeForecast?: boolean };
    output: StudyStatistics;
  };
  changeSavedSearch: { input: SavedSearchChange; output: null };
  undoTags: { input: { ticket: string }; output: null };
  browserSelection: { input: TagSelection; output: BrowserSelection };
  batchTagSummary: { input: TagSelection; output: BatchTagSummary };
  setNotesMarked: {
    input: TagSelection & { marked: boolean };
    output: { changed: number; undoTicket?: string };
  };
  changeTags: {
    input: TagSelection & { mode: TagMode; tags: string };
    output: { changed: number; undoTicket?: string };
  };
  toggleBrowserCards: { input: BrowserToggle; output: { changed: number } };
  changeCards: { input: { cardIds: number[] } & CardAction; output: { changed: number } };
  browserFilterValues: {
    input: { field: import("./search.ts").CollectionField };
    output: string[];
  };
  moveDestinations: { input: Record<string, never>; output: MoveDestination[] };
  moveCards: {
    input: { cardIds: number[]; deckId: number };
    output: { moved: number; undoTicket?: string };
  };
  undoMoveCards: { input: { ticket: string }; output: null };
  quitWorkspace: { input: Record<string, never>; output: null };
  chooseTransferImport: {
    input: Record<string, never>;
    output: (ImportCollection & { path: string }) | null;
  };
  chooseExportPath: {
    input: ImportCollection & { suggested: string; extension: string; label: string };
    output: string | null;
  };
  verifyImportCollection: { input: ImportCollection; output: null };
  applyMappedNotes: {
    input: ImportCollection & {
      path: string;
      logPath: string;
      typeId: number | null;
      deckId: number | null;
      fields: string[];
    };
    output: { found: number; detailsSaved: boolean };
  };
  transferContext: {
    input: Record<string, never>;
    output: {
      profile: string;
      collectionId: string;
      folder: string;
      language: string;
      currentDeckId: number;
      importDirectory: string;
      exportDirectory: string;
    };
  };
  releaseCollectionForImport: { input: ImportCollection & { backup: boolean }; output: null };
  resumeImportedCollection: { input: { profile: string; restoredBackup?: boolean }; output: null };
  commitPreparedFile: {
    input: Commands["importPreparedFile"]["input"] & {
      options?: DeckPackageOptions;
      logPath: string;
    };
    output: null;
  };
  importPreparedFile: {
    input: ImportCollection & {
      path: string;
      filename: string;
      counts: ImportCounts;
    } & (
        | { kind: "deck"; packageOptions: DeckPackageOptions }
        | { kind: "mnemosyne"; deckId: number; destinationDeck: string }
      );
    output: null;
  };
  chooseMediaFile: {
    input: ImportCollection & { name?: string };
    output: string | null;
  };
  rememberTransferDirectory: {
    input: { profile: string; kind: "import" | "export"; directory: string };
    output: null;
  };
  confirmTransfer: {
    input: ImportCollection & { title: string; message: string; action: string };
    output: boolean;
  };
  openPackageFile: { input: { path: string }; output: null };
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
  editorDuplicates: {
    input: { modelId: number; noteId?: number; firstField: string; index: number };
    output: {
      total: number;
      index: number;
      match: {
        id: number;
        decks: string[];
        fields: { name: string; value: string }[];
        tags: string[];
      } | null;
    };
  };
  copyNoteDraft: { input: EditTarget; output: CreationOptions };
  creationOptions: { input: Record<string, never>; output: CreationOptions };
  setFieldPin: { input: { modelId: number; name: string; pinned: boolean }; output: null };
  createNextNote: {
    input: Commands["createNote"]["input"];
    output: { guid: string; values: string[]; tags: string[] };
  };
  createNote: {
    input: {
      source?: { noteId: number; revision: string };
      guid: string;
      deckId: number;
      modelId: number;
      names: string[];
      fields: string[];
      tags: string;
    };
    output: null;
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
  noteImage: { input: { name: string; data?: string }; output: { name?: string; url?: string } };
  editableNote: { input: EditTarget; output: EditableNote };
  saveNote: { input: NoteChanges; output: null };
  saveNoteResult: { input: NoteChanges & { commandId: string }; output: boolean };
  browseCards: {
    input: {
      pageSize?: number;
      query: string;
      scope: CardScope;
      page: number;
      includeAnswer?: boolean;
      includeRetrievability?: boolean;
      sort?: CardSort;
      dueOrder?: "asc" | "desc";
    };
    output: CardResults;
  };
  cardGridSource: { input: Commands["browseCards"]["input"]; output: CardGridSource };
  browseCardGrid: {
    input: Omit<Commands["browseCards"]["input"], "pageSize">;
    output: CardGridResults;
  };
  browserMatchIds: {
    input: {
      mode: "cards" | "notes";
      query: string;
      scope: CardScope;
      order?: { sort?: CardSort };
    };
    output: number[];
  };
  browserRowRange: {
    input: Omit<Commands["browserMatchIds"]["input"], "order"> & {
      sort?: CardSort;
      anchorId: number;
      targetId: number;
    };
    output: number[];
  };
  noteGridSource: {
    input: Commands["browseNotes"]["input"] & {
      includeFaces?: boolean;
      includeRetrievability?: boolean;
    };
    output: NoteGridSource;
  };
  browseNoteGrid: { input: Commands["noteGridSource"]["input"]; output: NoteGridResults };
  browseNotes: {
    input: Omit<
      Commands["browseCards"]["input"],
      "dueOrder" | "includeAnswer" | "includeRetrievability" | "pageSize"
    >;
    output: NoteResults;
  };
  noteDetails: { input: { noteId: number }; output: NoteDetails };
  cardInspector: {
    input: { cardId: number };
    output: Pick<
      CardInfo,
      | "question"
      | "fields"
      | "questionMedia"
      | "answerMedia"
      | "tags"
      | "reviews"
      | "lapses"
      | "intervalDays"
      | "log"
    > & { logCount: number };
  };
  cardInfo: { input: { cardId: number }; output: CardInfo };
  reviewCardInfo: { input: { position: ReviewCardPosition }; output: CardInfo | null };
  cardFields: { input: { cardId: number }; output: CardFields };
  previewCard: {
    input: { cardId: number; search?: PreviewSearch; follow?: boolean };
    output: null;
  };
  previewPreferences: { input: Record<string, never>; output: { backOnly: boolean } };
  setPreviewBackOnly: { input: { enabled: boolean }; output: null };
  previewCardIds: { input: PreviewSearch; output: number[] };
  previewAt: { input: { token: string; index: number }; output: number };
  editCard: { input: { cardId: number }; output: null };
  library: { input: Record<string, never>; output: Library };
  deckCovers: { input: Record<string, never>; output: [path: string, art: DeckArt][] };
  setDeckCover: { input: { deckId: number; art: DeckArt | null }; output: null };
  pinDeck: { input: { deckId: number; pinned: boolean }; output: null };
  setSidebar: { input: { collapsed: boolean }; output: null };
  createDeck: { input: { name: string; art?: DeckArt }; output: { id: number } };
  native: { input: { action: NativeAction; deckId?: number; modelId?: number }; output: null };
}
export { browserActionShortcuts } from "./browser-shortcuts.ts";
export type Command = keyof Commands;
export type Call = <K extends Command>(
  command: K,
  input: Commands[K]["input"],
) => Promise<Commands[K]["output"]>;

export interface BrowserSelection {
  noteIds: number[];
  cardIds: number[];
  firstCardIds: number[];
}
export * from "./sync-account.ts";
