# Orbit Sync progress

<!-- sync:summary -->

**80.3% verified · 19.7% remaining**

61 of 76 checks verified. Of the 15 remaining, 11 are partial and 4 are open.

| Delivery slice               | Verified | Partial | Open | Complete |
| ---------------------------- | -------- | ------- | ---- | -------- |
| 0. Baseline and feasibility  | 7/8      | 1       | 0    | 87.5%    |
| 1. Local client and React    | 12/12    | 0       | 0    | 100.0%   |
| 2. Two replicas              | 13/13    | 0       | 0    | 100.0%   |
| 3. Real devices and recovery | 14/15    | 0       | 1    | 93.3%    |
| 4. Coverage and scale        | 9/19     | 10      | 0    | 47.4%    |
| 5. Opt-in rollout            | 6/9      | 0       | 3    | 66.7%    |

<!-- /sync:summary -->

Each checkbox is one acceptance check from the [six delivery slices](sync-engine.md#delivery-on-next).
The percentage counts verified checks across the whole milestone, including rollout.
Partial checks count toward remaining work. Time, effort and shipping risk vary by check.
A simulator pass leaves physical-device checks open.

Run `pnpm sync:progress` for the latest totals or `pnpm sync:progress --open` for the remaining work.
Use `pnpm --silent sync:progress --json` for machine-readable totals by slice.
To update, edit the checkboxes below, link a passing test or measurement, and run
`pnpm sync:progress --write`. Use **Partial** when some evidence exists but the exit condition
is still unmet. Reopen checks that regress. Git history records each change in scope or status.
The [sync workflow](../.github/workflows/sync.yml) checks the arithmetic and evidence paths.
It never awards credit based on a test count.

## 0. Baseline and feasibility

- [x] Measure [local, offline and catch-up grades on a Mac](sync-measurements.md).
- [x] Roll back the whole grade if [saving its encrypted queue entry fails](../apps/sync/test/replication.test.ts).
- [x] Publish changed keys [only for committed local writes](../apps/sync/test/local-changes.test.ts).
- [x] Reopen after [abrupt termination before upload or after a lost reply](../apps/sync/test/crash-recovery.test.ts) with the same grade ID and one review.
- [x] Exercise grade replay and undo through [Node](../apps/sync/test/review-undo.test.ts) and [Swift](../apps/mobile/modules/orbit-anki/tests/OrbitSyncTests.swift).
- [x] Kill both native hosts immediately before and after the database commit and verify zero or one complete grade. [Node and Swift restart tests](../apps/sync/test/commit/restart.test.ts) stop inside [SQLite callbacks](../packages/anki-core/native/src/sync/grade_commands/commit_probe.rs), reopen and check the other replica.
- [ ] **Partial** Compare native results and latency to an unmodified build on both bridges. [Mac timings](sync-measurements.md) compare runtime modes.
- [x] Resolve uncertain local commands after a lost process reply by durable command ID across restart. [Grade](../apps/sync/test/grade-command.test.ts), [note edit and deck rename](../apps/sync/test/edit-command.test.ts) tests cover the owner. [Chrome](../apps/sync/test/tab-commits.test.ts) drops save replies and [iOS](../apps/mobile/modules/orbit-anki/tests/EditCommandTests.swift) reopens after newer edits.

## 1. Local client and React

- [x] Use the [TypeScript client as plain JavaScript](../apps/sync/test/client-esm.test.ts) without React or Node. The [client coverage check](../packages/sync-client/README.md#testing-the-client) requires 100% line, function and branch coverage.
- [x] Share a [stable snapshot and one cold read](../packages/sync-client/test/client.test.js) across subscribers.
- [x] Keep later optimistic changes when [an earlier action rolls back](../packages/sync-client/test/client.test.js).
- [x] Recover a [failed first library read and retain visible results on refresh failure](../apps/sync/test/library-read.test.ts).
- [x] Follow peer changes in [mounted React views](../apps/sync/test/browser.test.ts) through the [shared provider](../packages/sync-client/src/react/sync-provider.ts). [Switching devices](../apps/sync/test/study-handoff.test.ts) checks the next card, edited content and daily review count after a failed pull. [Overlapping edits](../apps/sync/test/live-library.test.ts) exercise a slow library read.
- [x] Keep [review and quit responsive during a stuck upload](../apps/sync/test/worker.test.ts).
- [x] Grade and undo [offline in the web reviewer](../apps/sync/test/web-review.test.ts), then reconcile after reload.
- [x] Protect a revealed question when a peer changes the queue in [Electron](../apps/sync/test/review-window.test.ts) and [Swift](../apps/mobile/modules/orbit-anki/tests/OrbitSyncTests.swift).
- [x] Protect drafts from [incoming field and deck edits on iOS](../apps/mobile/modules/orbit-anki/tests/EditorSyncTests.swift).
- [x] Verify shared review and rename hooks end to end in the packaged mobile UI. [The Release app test](../apps/sync/test/mobile-ui/StudyTests.swift) uses the screens and waits for a Mac rename in the open library.
- [x] Run the complete browse, save, grade, undo and restart flow with a never-settling network on every host. [Chrome and Electron](../apps/sync/test/stalled-study.test.ts) and [the iPhone simulator](../apps/sync/test/mobile-ui/study.test.ts) use [shared database checks](../apps/sync/test/stalled-study.ts) for four pending operations, one review and two-way convergence.
- [x] Demonstrate bounded cache memory under rapid navigation and repeated profile changes with active React transitions. [Chrome measurements](sync-measurements.md#cache-retention-during-react-transitions) track live snapshots across [12 profiles](../apps/sync/test/cache-transition.test.ts).

## 2. Two replicas

- [x] Deduplicate [retries after a lost response and relay restart](../apps/sync/test/replication.test.ts). Verify [individual upload receipts](../apps/sync/test/upload-receipt.test.ts) across shutdown, conflicting answers and a lost reply.
- [x] Let the [server order competing grades and reject stale edits](../apps/sync/test/authority.test.ts) using opaque versions.
- [x] Merge [offline edits to different note fields in either order](../apps/sync/test/note-fields.test.ts).
- [x] Retain [conflicting edits and reject stale resolutions](../apps/sync/test/conflicts.test.ts).
- [x] Sync [nested decks, cards, notes, grades, daily progress and deletion](../apps/sync/test/study.test.ts).
- [x] Reconcile [clock collisions and late reviews](../apps/sync/test/review-time.test.ts) without double counting.
- [x] Preserve unrelated [review undo and redo](../apps/sync/test/review-undo.test.ts) and invalidate stale actions.
- [x] Resume [paged catch-up across repeated outages](../apps/sync/test/offline.test.ts) and [overlapping uploads](../apps/sync/test/upload-ahead.test.ts). A [reconnect during a lost reply](../apps/sync/test/reconnect-race.test.ts) retries both saved grades immediately and verifies each once on the peer.
- [x] Refuse uploads to a restored or rewritten [collection log](../apps/sync/test/checkpoint.test.ts) or [attachment log](../apps/sync/test/media-checkpoint.test.ts). [Parallel transfer checks](../packages/sync-client/test/parallel-history.test.js) also pause when overlapping reads and uploads disagree at the same log position.
- [x] Pause incompatible clients and servers [without losing the queued grade](../apps/sync/test/update-browser.test.ts).
- [x] Compare offline grades, note edits and renames with an [independent three-device model](../apps/sync/test/offline-scenario.test.ts).
- [x] Compare [normalized state](../apps/sync/test/convergence.ts) at every drained prefix, including tombstones, conflicts and media references. [Batch and single-entry replay](../apps/sync/test/replay-prefix.ts) cover the nine concurrent writes. [Creation and deletion](../apps/sync/test/offline-attachment.ts) cover the last two positions in each seeded round.
- [x] Compare [Node grades and ordered replay](../apps/sync/test/scheduling.test.ts) and [Swift results](../apps/mobile/modules/orbit-anki/tests/SchedulingParityTests.swift) with [unmodified Anki](../apps/sync/test/scheduling/stock.py) after grading and undo. Cover FSRS, custom scheduling results, both filtered deck modes and rollover.

## 3. Real devices and recovery

- [x] Run an [authenticated self-hosted Rust relay](../apps/sync/test/replication.test.ts) with independent device grants.
- [x] Install a [verified encrypted starting copy](../apps/sync/test/pairing.test.ts) while preserving the original.
- [x] Exchange [decks, content, history, progress and media between Mac and iOS simulator](../apps/sync/test/ios.test.ts).
- [x] Revoke and expire [device sessions](../apps/sync/test/sessions.test.ts) and recover saved offline work.
- [x] [Back up and restore a running relay](../apps/sync/test/backup.test.ts) and verify device access after restore.
- [x] Protect [incomplete profiles](../apps/sync/test/profile-recovery.test.ts) and [missing iOS databases](../apps/mobile/modules/orbit-anki/tests/ProfileRecoveryTests.swift).
- [x] Persist [attachment jobs with note edits](../apps/sync/test/attachment-jobs.test.ts) and [prioritize review files](../apps/sync/test/media-priority.test.ts).
- [x] Study during [initial media downloads](../apps/sync/test/initial-media.test.ts) and [prevent timed grades on missing questions](../apps/sync/test/review-media-browser.test.ts).
- [x] Pause at unreadable encrypted [collection](../apps/sync/test/replay-recovery.test.ts) and [media](../apps/sync/test/media-recovery.test.ts) changes, then retry after repair.
- [x] Keep grades queued on a [full relay and isolate attachment storage limits](../apps/sync/test/capacity.test.ts).
- [x] Rebuild [missing or truncated attachment chunks](../apps/sync/test/media-repair.test.ts) during incremental transfer while [checking history before uploads](../apps/sync/test/media-checkpoint.test.ts).
- [ ] Pair a physical iPhone, interrupt setup, grade offline, reconnect to Mac and verify the result on iPad.
- [x] Recover a lost device key through a trusted device or recovery key, and rotate keys after revocation. [Desktop link recovery](../apps/sync/test/recover-link.test.ts) restores access with a fresh owner invitation and preserves pending grades and media. [iOS simulator recovery](../apps/mobile/modules/orbit-anki/tests/RelayTests.swift) replaces a missing Keychain entry and sends a queued deck rename to the [Mac](../apps/sync/test/ios.test.ts). [Manual rotation](../apps/sync/test/rotation.test.ts) re-encrypts confirmed desktop state in a fresh enrollment after revocation. The [simulator switch](../apps/mobile/modules/orbit-anki/tests/RotationTests.swift) checks both histories, blocks unsent grades and media, archives the original and syncs under the new key. Physical-device validation is tracked separately above.
- [x] Verify signed device membership on protected routes and reject retired generations at startup on [pinned hosts](../apps/sync/README.md#pin-the-signed-enrollment). [Relay tests](../apps/sync/test/membership.test.ts) cover forged grants, delegated devices, restored registries and compatibility with unpinned legacy installations.
- [x] Preview [matches and unique changes](../apps/sync/README.md#compare-two-existing-libraries) before importing a second existing library into the chosen starting collection. Verify [read-only previews and selection](../apps/sync/test/compare.test.ts), [collision handling](../apps/sync/test/compare-guards.test.ts) and [import through a second replica](../apps/sync/test/compare-import.test.ts).

## 4. Coverage and scale

- [x] Sync [study sets and membership](../apps/sync/test/study-sets.test.ts) and [restore a deleted set offline](../apps/sync/test/study-sets-browser.test.ts).
- [x] Sync [saved searches, covers and flag names](../apps/sync/test/library.test.ts) and [scheduling settings](../apps/sync/test/settings.test.ts).
- [x] Merge [independent tag changes](../apps/sync/test/note-tags.test.ts) and protect [deck moves against stale deletions](../apps/sync/test/deck-lifetime.test.ts).
- [x] Compare and restore [competing answers](../apps/sync/test/review-branch.test.ts) and [retained changes in React](../apps/sync/test/conflict-browser.test.ts).
- [x] Resume [fragmented imports](../apps/sync/test/fragments.test.ts) and [recover a competing import atomically](../apps/sync/test/import-recovery.test.ts).
- [x] Keep [portable exports free of replica state](../apps/sync/test/export.test.ts).
- [ ] **Partial** Audit every writer against captured changes. The [writer inventory](../apps/sync/test/writers/README.md) covers [direct SQL including assigned IDs and name replacements](../apps/sync/test/writer-sql.test.ts), database repair, schema conversion, [mapped text and deck package imports](../apps/sync/test/writer-transfer.test.ts), [automatic unburying and filtered decks](../apps/sync/test/writer-queue.test.ts), [manual scheduling](../apps/sync/test/writer-schedule.test.ts), [deck moves and custom study](../apps/sync/test/writer-deck.test.ts) and [note type restoration and bulk replacement](../apps/sync/test/writer-editor.test.ts). [Media repair](../apps/sync/test/writer-media.test.ts) checks a failed rename, retry, trash and restore. [Conflict decisions](../apps/sync/test/writer-conflict.test.ts) cover keeping or restoring competing notes and grades. [File replacement](../apps/sync/test/writer-replacement.test.ts) checks that an unsent grade survives a rejected restore and reaches the peer. [Preset saves](../apps/sync/test/writer-preset.test.ts) cover rescheduling and competing grades. [Assignments](../apps/sync/test/preset-membership.test.ts) and [pre-upgrade writes](../apps/sync/test/preset-compatibility.test.ts) cover deletion races. [Host command checks](../apps/sync/test/writers/commands.md) track literal RPCs and nested actions. [Mixed study patches](../apps/sync/test/writer-study-patch.test.ts) cover rollback during restore and capture, retry, undo and redo. Named patches also cover membership failure and competing grades in both orders. [Desktop tag edits and menu history](../apps/sync/test/writer-dynamic.test.ts) check rollback through Time Machine and recovery on a second device. [Host access checks](../apps/sync/test/writer-dispatch.test.ts) track indirect commands and database handles. [iOS edit recovery](../apps/mobile/modules/orbit-anki/tests/EditRollbackTests.swift) covers interrupted note and deck saves across restart. The source checks cannot prove coverage of aliased calls or changes inside existing helpers.
- [x] Preserve field identity through note type changes, reordering and incompatible schema conversions. [Equal text, removal, rollback and restart](../apps/sync/test/field-layout.test.ts), [iOS restart](../apps/mobile/modules/orbit-anki/tests/FieldLayoutTests.swift) and [incompatible field mappings](../apps/sync/test/field-conversion.test.ts) verify the protocol 5 guard. [Review history](../apps/sync/test/writer-conversion.test.ts) stays on the mapped card. [Older edits](../apps/sync/test/field-compatibility.test.ts) stay available for comparison after a guarded reorder. [In-place schema conversion](../apps/sync/test/writer-schema.test.ts) is blocked on linked profiles.
- [x] Verify [backup privacy](../apps/sync/test/export.test.ts) and [stock Anki import, database check and reopen](../apps/sync/test/stock-archive.py) for native backups and modern and legacy collection exports.
- [x] Compact behind a verified snapshot and recover an expired cursor with pending edits and previously accepted uploads. [Packed restore tests](../apps/sync/test/backup.test.ts) cover lossless storage compaction, pending offline grades and lost upload replies. [Confirmed desktop snapshots](../apps/sync/test/confirmed-snapshot.test.ts) replay the original seed independently, preserve staged imports and reject a fork at the same cursor. A [third desktop](../apps/sync/test/scheduling/exercise.ts) verifies the confirmed grade and subsequent undo against stock Anki. The [iOS simulator](../apps/mobile/modules/orbit-anki/tests/ConfirmedSnapshotTests.swift) checks the same-cursor fork before installation, applies a later review and sends an offline grade after restart. [Signed retention](../apps/sync/test/retention.test.ts) removes older packet bodies from SQLite and replays the archived prefix for devices with pending grades and lost replies. [Core tests](../packages/sync-engine/tests/recovery/archive.rs) cross two boundaries and reject damaged archives. [Desktop recovery](../apps/sync/test/recover-cursor.test.ts) runs a signed expiration and checks stale upload rejection, pending reviews, lost replies, a competing grade, imports and partial media transfers. The same suite rebuilds two successive snapshots from signed receipts with that archive missing and joins a fresh desktop. The iOS recovery test removes the archive after offline study, rebuilds from a newer snapshot, verifies the original pending queue in the archived profile and checks the recovered grade on the Mac. [Expiration](../apps/sync/README.md#expire-older-collection-packets-during-restore) requires separate owner approval and preserves retry hashes and fragment checkpoints across later backups.
- [ ] **Partial** Preserve references during media collisions and garbage-collect only after checking all live and recoverable copies. [Offline additions](../apps/sync/test/media-collision.test.ts) keep different images and recordings attached to the intended notes across restart. [Repair](../apps/sync/test/writer-media.test.ts) protects renamed files. Concurrent legacy and compressed package imports preserve ordinary note attachments, [static template and CSS references](../packages/anki-core/native/patches/template_media.rs) and [same-name note types](../packages/anki-core/native/src/sync/names.rs). [External replacements](../apps/sync/test/media-history.test.ts) can be downloaded offline on web and [exported on iOS while paused](../apps/mobile/modules/orbit-anki/tests/MediaRecoveryTests.swift). The package round trip includes browser-only preview images. [Field recovery](../apps/sync/test/field-recovery.test.ts) covers rich text images and sound tags on web with transfers paused and after reconnect. [Source-preserving edits](../packages/study-sync/test/field-attachments.test.ts) are shared with iOS. The [simulator test](../apps/mobile/modules/orbit-anki/tests/MediaRecoveryTests.swift) verifies paused recovery, a saved note reaching another replica and refusal to overwrite an unrelated copy. [Nested stylesheet imports](../packages/anki-core/native/patches/stylesheet_media.rs) resolve static underscore references from leaves to roots. The collision tests cover shared dependencies, offline exchange, re-export, cycle rejection and the 16 MiB export limit. [Media cleanup](../apps/sync/test/media-cleanup.test.ts) rechecks queued versions, confirmed rows, conflicts and attachment jobs before trashing on desktop. Partial packets defer cleanup. [Field history](../apps/sync/test/media-removal.test.ts) can recover an ordered deletion that raced an offline note, even when the inbox has no conflicting uploads. [HTML media paths](../packages/anki-core/native/patches/field_media.rs) distinguish percent-encoded URLs from literal sound tags across capture, priority download, cleanup and paired import. [Saved pack cleanup](../apps/sync/test/attachment-retirement.test.ts) retries interrupted deletion after the final job commits and verifies delivery from the sealed journal after restart. [Private seed recovery](../apps/sync/test/initial-media.test.ts) preserves interrupted downloads after an ordered deletion, resumes across restart and leaves newer working files untouched. [Live field history](../apps/sync/test/live-field-history.test.ts) refreshes the open picker after a private download at an unchanged cursor. Chrome checks that an unrelated file gets no additional reads and the draft stays clean. Physical-device UI, dynamically constructed filenames, missing originals outside the retained seed and safe removal of private recovery objects still need coverage.
- [ ] **Partial** Complete the [release workload matrix](sync-engine.md#budgets-to-test) on reference Mac, iPhone and iPad with at least 1,000 interactions per condition. [Repeated keyboard runs](sync-measurements.md#repeated-keyboard-grading-across-launches) cover 1,000 grades per condition on one Mac with sync disabled, a healthy 50 ms relay, [offline study through restart](../apps/sync/test/review-restart.test.ts), a stalled endpoint, a 2 s round trip with a lost upload response and repeated disconnects. [Active replay](sync-measurements.md#keyboard-grades-during-active-replay) covers more than 1,000 grades each during catch-up with note edits and with grades in a separate deck tree.
- [ ] **Partial** Meet the input feedback budget of one frame at p95 and 50 ms at p99, including during catch-up. [Mac results](sync-measurements.md#keyboard-grading-in-chrome).
- [ ] **Partial** Save a grade or ordinary note durably within 30 ms at p95 and 75 ms at p99. [Grade measurements](sync-measurements.md#cost-of-a-grade).
- [ ] **Partial** Show a usable prewarmed text card within 80 ms at p95 and report motion separately. [Chrome results](sync-measurements.md#keyboard-grading-in-chrome).
- [ ] **Partial** Populate the warm library and browser within 100 ms at p95 and measure cold launch, search and Statistics separately. [Mac navigation measurements](sync-measurements.md#warm-library-and-card-browser) cover four sync conditions. Reference iPhone, iPad and remaining network workloads are open.
- [ ] **Partial** Limit sync overhead to 5 ms at p95 with no sync UI task over 50 ms. [Mac comparison](sync-measurements.md).
- [ ] **Partial** Show peer edits within 500 ms at p95 and 2 s at p99 over a 50 ms round trip. [Mac measurements](sync-measurements.md#visible-peer-updates) cover 1,000 grades and 1,000 renames. Physical devices remain open.
- [ ] **Partial** Receive the first page within 1 s and drain 10,000 changes within 15 s while grading stays in budget at 50 ms RTT and 20 Mbps. [Reconnect measurements](sync-measurements.md#catch-up-during-study).

## 5. Opt-in rollout

- [x] Document [self-hosting, backup, restore and repair](../apps/sync/README.md).
- [x] Exercise [legacy Anki sync](../packages/collection/test/native-sync.test.ts) separately from Orbit replication.
- [x] Enforce [one sync mode](sync-engine.md#choosing-a-sync-mode) across startup, manual commands, timers, restore and quit. [Owner tests](../apps/sync/test/sync-mode.test.ts) record Anki requests through replacement and restart. [Timer tests](../packages/collection/test/native-sync-automatic.test.ts) exercise queued work across profile changes. Local-only checks cover the [scheduler](../packages/sync-client/test/local-only.test.js), [Mac and browser](../apps/sync/test/local-only.test.ts) and [iOS](../apps/mobile/modules/orbit-anki/tests/LocalOnlyTests.swift).
- [x] Offer a [resumable opt-in Anki migration](../apps/sync/README.md#migrate-a-closed-anki-profile-to-orbit) with a final sync choice, inventory, backup and verified cutover. [Desktop tests](../apps/sync/test/migration.test.ts) resume across CLI processes, join a new device, reject damaged copies and stop on a late local or remote review. The optional Anki status check uses a disposable stock server. Users complete any final transfer in the existing sync dialog.
- [x] Drill [rollback after new Orbit edits](../apps/sync/README.md#roll-back-to-a-local-copy-after-studying-in-orbit), preserving both the current copy and the old remote. The [desktop drill](../apps/sync/test/rollback.test.ts) verifies grades, content, sets, media and the untouched pending queue. A fresh download from a disposable stock Anki server verifies the old remote, and the local fork requires full reconciliation.
- [x] Provide [redacted queue age and cursor lag](../apps/sync/test/diagnostics.test.ts) and [service-wide pause](../apps/sync/test/service.test.ts). Preserve local capture across a [profile restart](../apps/sync/test/profile-pause.test.ts), [desktop Preferences](../apps/sync/test/desktop-account.test.ts), [browser tabs](../apps/sync/test/tab-commits.test.ts) and [iOS offline grading](../apps/mobile/modules/orbit-anki/tests/ProfileRecoveryTests.swift). The [packaged simulator test](../apps/sync/test/mobile-ui/study.test.ts) checks both streams stay quiet on restart until resume.
- [ ] Complete independent security and recovery review, including key handling, deletion and retention.
- [ ] Validate packaged apps and internal profiles, then run the proposed 30-day invited beta without unexplained divergence or lost commits.
- [ ] Default new links to Orbit after all release gates pass, then complete the hosted AnkiWeb sunset while preserving local-only use and file interchange.
