import type { BrowserCommands } from "./browser.ts";
import type { CatalogCommands } from "./type-catalog.ts";
import type { CustomStudyCommands } from "./custom-study.ts";
import type { DeckLimitCommands } from "./deck-limits.ts";
import type { DeckOrganizationCommands } from "./deck-organization.ts";
import type { DeleteCommands } from "./note-deletion.ts";
import type { FieldCommands } from "./note-fields.ts";
import type { LayoutCommands } from "./template-layout.ts";
import type { MaintenanceCommands } from "./maintenance.ts";
import type { MediaCommands } from "./media-library.ts";
import type { NoteEditorCommands } from "./note-editor.ts";
import type { PresetCommands } from "./presets/index.ts";
import type { ReplaceCommands } from "./note-replace.ts";
import type { ScheduleCommands } from "./card-schedule.ts";
import type { SidebarCommands } from "./browser-sidebar.ts";
import type { StatisticsCommands } from "./statistics.ts";
import type { StudyReviewCommands } from "./study-review.ts";
import type { StudySetCommands } from "./study-sets.ts";
import type { SyncCommands } from "./sync.ts";
import type { TagCatalogCommands } from "./tag-catalog.ts";
import type { TimeMachineCommands } from "./time-machine.ts";
import type { TransferCommands } from "./transfers.ts";
import type { TypeChangeCommands } from "./note-type-change.ts";
import type { WorkspaceCommands } from "./workspace.ts";

export * from "./deck-art.ts";
export * from "./deck-path.ts";
export { submitCommand } from "@orbit/sync-client";
export type { ProfileOperation, ProfileOverview } from "./profiles.ts";
export { validBrowserToggle } from "./browser-toggle.ts";
export type { BrowserToggle } from "./browser-toggle.ts";
export * from "./browser-sidebar.ts";
export * from "./tag-catalog.ts";
export * from "./presets/index.ts";
export * from "./study-preferences.ts";
export type { PreparedStudyTurn, StudyQueueCard, StudyLogEntry } from "./study-review.ts";
export type { Replacement, ReplaceScope } from "./note-replace.ts";
export * from "./custom-study.ts";
export type { DeckLimits, LimitOverrides, LimitPolicies } from "./deck-limits.ts";
export { validLimitPolicies } from "./deck-limits.ts";
export type { DeckOrganization, DeckDeletion } from "./deck-organization.ts";
export type { TypeChangeScope, TypeMapping, TypeConversion } from "./note-type-change.ts";
export type { DeletePreview } from "./note-deletion.ts";
export type { ScheduleScope, ScheduleChange, ManualRating } from "./card-schedule.ts";
export {
  stockNoteTypes,
  isStockNoteType,
  type StockNoteType,
  type CatalogType,
  type CatalogTemplate,
  type LatexSettings,
} from "./type-catalog.ts";
export type { FieldChange, FieldDefinition, FieldSettings, SchemaField } from "./note-fields.ts";
export type {
  TemplateLayout,
  LayoutSource,
  LayoutChange,
  LayoutPreview,
  LayoutFace,
} from "./template-layout.ts";
export type { MediaKind, MediaFile, MediaUsage } from "./media-library.ts";
export type {
  ImportCollection,
  TextImportContext,
  ImportOptions,
  ImportReport,
  TextPreview,
} from "./text-import.ts";
export * from "./time-machine.ts";
export * from "./study-sets.ts";
export * from "./export.ts";
export { validSyncSettings } from "./sync.ts";
export type {
  CommitNotice,
  CollectionTransfer,
  FullSyncDirection,
  SyncOverview,
  SyncActivity,
  SyncSettings,
} from "./sync.ts";
export type {
  MediaCheck,
  EmptyCardGroup,
  EmptyCardReport,
  EmptyCardReceipt,
  DuplicateGroup,
  DatabaseCheck,
} from "./maintenance.ts";
export * from "./backups.ts";
export type {
  FilteredOptions,
  FilterTerm,
  FilteredDraft,
  FilteredPreview,
  FilteredPreviewSource,
  StudyClock,
} from "./filtered-deck.ts";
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
} from "./statistics.ts";
export type { SavedSearch, SavedSearchChange } from "./saved-search.ts";
export type { CardInfo, ReviewEvent } from "./card-info.ts";
export * from "./deck-package.ts";
export { browserActionShortcuts } from "./browser-shortcuts.ts";
export * from "./sync-account.ts";
export {
  type EditTarget,
  type ReviewEditTarget,
  type NoteEditorTarget,
  type CardFields,
  type NoteTemplate,
  type EditableNote,
  type NoteChanges,
  type NoteModel,
  type CreationOptions,
} from "./note-editor.ts";
export {
  cardScopes,
  type CardScope,
  cardSortColumns,
  type CardSortColumn,
  noteSortColumns,
  type NoteSortColumn,
  type NoteColumnKey,
  type CardSort,
  type BrowserCard,
  type BrowserNote,
  type BrowserPage,
  type PreviewSearch,
  type PreviewCursor,
  type PreviewLocation,
  type BrowserTextAppearance,
  type BrowserCardRow,
  type CardGridRow,
  type CardGridSourceRow,
  type CardGridSource,
  type CardResults,
  type CardGridResults,
  type NoteGridSourceRow,
  type NoteGridSource,
  type NoteGridRow,
  type NoteGridResults,
  type NoteResults,
  type NoteDetails,
  type MoveDestination,
  schedulingActions,
  type SchedulingAction,
  type CardAction,
  type TagSelection,
  type TagMode,
  type BatchTagSummary,
  type BrowserSelection,
} from "./browser.ts";
export {
  type ReviewCardPosition,
  type DeckRow,
  type Library,
  nativeActions,
  type NativeAction,
  type CollectionHistoryState,
  type ReviewSummary,
} from "./workspace.ts";
export type { BrowserTemplateSettings } from "@orbit/anki.js/types";

/**
 * Collection and host operations share this type. A command is only exposed
 * to the renderer when apps/api explicitly accepts and validates it.
 * Add new input/output pairs in the owning feature's command interface.
 */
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
    CatalogCommands,
    NoteEditorCommands,
    BrowserCommands,
    SyncCommands,
    TransferCommands,
    MaintenanceCommands,
    StatisticsCommands,
    WorkspaceCommands {}

export type Command = keyof Commands;
export type Call = <K extends Command>(
  command: K,
  input: Commands[K]["input"],
) => Promise<Commands[K]["output"]>;
