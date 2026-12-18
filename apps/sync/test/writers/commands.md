# Native commands used by Orbit

Each row groups calls by the effect to look for during review. A name in
this table means the app references it. See the [row audits](README.md)
for what has been proven through the relay. A lookup can still write,
especially when the scheduler notices a new day.

| Review area                         | Both hosts                                                    | Desktop only                                                                                                                                                                                                                 | iOS only                              |
| ----------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Open or replace collection          | OpenCollection CloseCollection ImportAnkiPackage OrbitProfile | CreateBackup ImportJsonFile                                                                                                                                                                                                  | ExportAnkiPackage                     |
| Collection and attachment protocols | OrbitSync OrbitMedia                                          |                                                                                                                                                                                                                              |                                       |
| Review and day rollover             | AnswerCard OrbitAnswerCard GetQueuedCards SchedTimingToday    | GradeNow                                                                                                                                                                                                                     |                                       |
| Scheduling and flags                | BuryOrSuspendCards OrbitStudyPatch                            | RestoreBuriedAndSuspendedCards ScheduleCardsAsNew SetDueDate SetFlag SortCards SetDeck                                                                                                                                       |                                       |
| Undo history                        | Undo GetUndoStatus                                            | MergeUndoEntries Redo                                                                                                                                                                                                        |                                       |
| Deck hierarchy and selection        | AddDeck RemoveDecks RenameDeck SetCurrentDeck                 | ReparentDecks                                                                                                                                                                                                                |                                       |
| Filtered decks and custom study     |                                                               | AddOrUpdateFilteredDeck CustomStudy EmptyFilteredDeck GetOrCreateFilteredDeck RebuildFilteredDeck                                                                                                                            |                                       |
| Presets and rescheduling            |                                                               | UpdateDeckConfigs                                                                                                                                                                                                            |                                       |
| Notes and cards                     | AddNote OrbitEdit RemoveNotes UpdateNotes                     | RemoveCards FindAndReplace                                                                                                                                                                                                   |                                       |
| Tags                                |                                                               | AddNoteTags ClearUnusedTags FindAndReplaceTag RemoveNoteTags RemoveTags RenameTags ReparentTags                                                                                                                              |                                       |
| Note type and card generation       |                                                               | AddNotetype AddNotetypeLegacy ChangeNotetype RemoveNotetype RestoreNotetypeToStock UpdateNotetype                                                                                                                            |                                       |
| Preferences and settings            | SetConfigJson                                                 | SetConfigJsonNoUndo SetConfigString SetGraphPreferences SetPreferences                                                                                                                                                       |                                       |
| Repair and generated media          |                                                               | AddMediaFile CheckDatabase CheckMedia RestoreTrash TrashMediaFiles                                                                                                                                                           |                                       |
| Separate Anki service               |                                                               | AbortMediaSync AbortSync FullUploadOrDownload MediaSyncStatus SyncCollection SyncLogin SyncMedia SyncStatus                                                                                                                  |                                       |
| Progress and cancellation           |                                                               | LatestProgress SetWantsAbort                                                                                                                                                                                                 |                                       |
| Deck lookups and defaults           | DeckTree GetCurrentDeck GetDeck GetDeckNames NewDeck          | CustomStudyDefaults FilteredDeckOrderLabels GetDeckConfigLegacy GetDeckConfigsForUpdate GetDeckIdByName GetDeckLegacy                                                                                                        |                                       |
| Editor lookups and validation       | GetCard GetFieldNames GetNote NewNote NoteFieldsCheck         | AllTags CardsOfNote ClozeNumbersInNote FieldNamesForNotes GetChangeNotetypeInfo GetEmptyCards GetImageOcclusionFields GetNotetype GetNotetypeLegacy GetNotetypeNames GetSingleNotetypeOfNotes GetStockNotetypeLegacy TagTree | GetNotetypeIdByName OrbitStudyStorage |
| Scheduling previews and statistics  | DescribeNextStates                                            | CardStats ComputeFsrsParams ComputeOptimalRetention EvaluateParamsLegacy GetRetentionWorkload Graphs RepositionDefaults ScheduleCardsAsNewDefaults SimulateFsrsReview                                                        |                                       |
| Settings lookups                    |                                                               | GetConfigBool GetConfigJson GetConfigString GetGraphPreferences GetPreferences                                                                                                                                               |                                       |
| Search                              | BuildSearchString SearchCards                                 | JoinSearchNodes ReplaceSearchNode SearchNotes                                                                                                                                                                                |                                       |
| Rendering and formatting            | RenderExistingCard StripHtml                                  | CompareAnswer EncodeIriPaths ExtractAvTags ExtractClozeForTyping ExtractLatex HtmlToTextLine RenderUncommittedCardLegacy TranslateString                                                                                     |                                       |

## Commands inside the two protocols

The same outer call can either read local status or install a page of
remote edits. Track the Rust request variants separately so extending
an existing protocol also requires review.

| Review area                  | OrbitSync                                                                                                 | OrbitMedia                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Local setup and queries      | InspectReplica Enable DeletionPreview LibraryItems ReviewDays ReviewLog Status WatchReview ReviewAffected | Status                                      |
| Study sets                   | StudyCards StudySets StudySetImportStatus ImportStudySets EditStudySet                                    |                                             |
| Review and edit receipts     | AnswerTime EditReceipt GradeCommand ReviewReceipt                                                         |                                             |
| Upload and local observation | HasPending Pending UploadStatus TakeLocalChanges ObserveTables TakeTableChanges                           | Pending Stage PlanJobs                      |
| Attachment work              | MediaCleanup RetainBeforeTrash MediaJobCount MediaJobs FinishMediaJobs                                    | SeedChunk SeedFailed                        |
| Conflict resolution          | Conflicts InspectConflicts ResolveConflict                                                                |                                             |
| Closed profile recovery      | BeginRecovery RecoveryPending FinishRecovery                                                              |                                             |
| Remote replay                | ApplyGroup BeginApply ContinueApply Apply                                                                 | Plan Preview Apply                          |
| Saved attachment versions    |                                                                                                           | ConflictPage ExportConflict RecoverConflict |

iOS uses `SetConfigJson` for deck covers. The ordinary Anki configuration write is undoable and observed by the collection journal. `ObserveTables` subscribes to SQLite commit notifications and `TakeTableChanges` drains them without writing collection rows.

`BeginRecovery` verifies a closed backup beside a private staged snapshot.
`RecoveryPending` retires confirmed IDs from a temporary queue and reads
the next original packet. Only normal remote replay applies study changes.
`FinishRecovery` copies local command receipts and media jobs into the staged
collection after the relay has decided every queued operation. A final
[SQLite check](../recovery-integrity.test.ts) runs inside that transaction
so a damaged result cannot be installed on either platform. These actions
run only during installation and never target the open study profile.

`PlanJobs` stages saved attachments on the media worker and returns their
durable IDs alongside the next transfer plan. Only those IDs may be retired
by `FinishMediaJobs`. A failed scan can repeat staging without uploading a
second copy. Both hosts use this operation.

`ConflictPage` reads the local history. `ExportConflict` writes a verified
copy to the share cache. `RecoverConflict` installs a separate working file
for a draft without replacing the original. Saving that draft goes through
ordinary note capture and attachment jobs.

`MediaCleanup` filters Anki's unused-file candidates on the collection
owner. It checks pending uploads, confirmed rows behind local edits, saved
conflicts and attachment jobs. A partially received edit can reference any
file, so cleanup waits for the last part. This check covers the local replica.
A disconnected device can still have references this device has never seen.

`RetainBeforeTrash` runs after the user confirms the selection. On a
paired profile it opens the private media journal, initializing it from
the seed if needed. For each tracked file it verifies the archived bytes
or saves an independent copy under the recorded digest. A failure leaves
the working files in place. The command changes no collection rows,
outbox entries or cursors. The scanner observes the actual removal after
`TrashMediaFiles` and queues it for ordered replay. Local-only profiles
skip the archive entirely. See the [publisher tests](../seed-cleanup.test.ts).

## Commands inside the study client

The host binds a private folder once via `OrbitStudyStorage`. The Expo bridge
passes study requests through the trusted `OrbitProfile` host, which binds the
pairing state and dispatches only `OrbitStudy` actions. Opening a paired profile can import a
legacy shelf into the encrypted queue. History and local shelves stay private.

| Review area     | OrbitStudy                                                                                                | Review                       |
| --------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------- |
| Queries         | Search OpenSearch EndSearch Page Filter Detail ScheduledCounts Timing Library Decks ReviewDays            | Current Result Progress      |
| Editing         | SubmitDeck DeckSaved SubmitNote NoteSaved Deletion SaveCover                                              |                              |
| Reviewer        | Review                                                                                                    | Next Refresh Grade Bury Undo |
| Private history | History ClearHistory                                                                                      |                              |
| Study sets      | StudyCards StudySets StudySet EditMembership LocalMembership RestoreSet ChangeStudyCards UndoStudyChanges |                              |

## Commands inside the trusted profile host

The host checks replica files before opening Anki. Snapshot creation uses
a fixed `VACUUM INTO ?` with a bound destination. Verification reads the
saved receipt and checks database integrity before publication.
The three [journal entry points](../../../../packages/anki-core/native/src/study/profile/journal.rs)
restrict replay, collection conflicts and media operations independently.
The host supplies the private directory, key and active review content.

| Review area                 | OrbitProfile                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Opening and recovery        | CheckFiles CheckJournal Open Pause Installation                                      |
| Enrollment and verification | Enroll WriteSeed PairingMaterial PlanSnapshot RestoreSnapshot RotationHistory Verify |
| Study and device updates    | Study Widget MediaReady Replay Journal MediaJournal                                  |
| Package transfers           | ImportDeck ExportDeck                                                                |

## Commands inside a staged installation

Only the host may attach the validated device credential or report that
the relay accepted a verification probe. A failed check leaves the current
library in place. The recovery session only accepts replay operations.

| Review area          | Installation         |
| -------------------- | -------------------- |
| Setup                | Begin Plan Stage     |
| Receipt verification | Probe Accepted       |
| Stranded queue       | Pending Status Apply |
| Publication          | Finish               |
