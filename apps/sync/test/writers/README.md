# Auditing a collection write

A remote device can agree with the relay's position and still lack an edit.
For example, a repair might change the ID of a card but send only the removal
of its original ID. Both devices would process the packet successfully. The
receiver would have one fewer card.

[The audit](audit.ts) uses two copies of one small collection and a disposable
Rust relay. Run it from the repository root after building the native engine
and relay as described in [Verify](../../README.md#verify).

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" node --test apps/sync/test/writer-*.test.ts
```

## What counts as evidence?

```text
                       local command
                            |
     first snapshot ---> commit ---> second snapshot
            |                               |
            +------ changed keys -----------+----> expected values
                         |                               |
                 compare with shadow                     |
                         |                               |
          restart or upload -> relay -> replay -----> compare both copies
```

1. [Read the tables independently](snapshot.ts). The expected changes come
   from the original and committed rows, before the author processes any
   server reply. The test reads all columns, including binary configuration
   and identity data. It treats missing and default preferences alike and
   separates each saved search, flag label and deck cover.
2. Compare changed identities with the local shadow. This table remembers
   the last confirmed row under each outstanding edit. A clean test starts
   without a shadow. An ordinary edit to one card must not claim another.
   The temporary table of touched keys must already be empty.
3. Drain the author and peer through the actual relay. Compare the result
   on **each** device with the second snapshot. This catches incomplete
   payloads and incorrect merges even when the shadow contained every key.
   Neither device should queue an echo.

These checks are for isolated edits with no competing writers. A conflicting
grade is allowed to change during reconciliation. Use the [authority tests](../authority.test.ts)
and [offline scenarios](../offline-scenario.test.ts) for those cases.
For [conflict decisions](../writer-conflict.test.ts), wait for both devices
to agree on the winner and the retained version, then audit the next write.

```text
  Mac grade ----+
                +--> relay orders both --> both devices display one conflict
  phone grade --+                                 |
                                   take the first snapshot here
                                                  |
                                 +----------------+---------------+
                                 |                                |
                               keep                             restore
                                 |                                |
                         decision row only            decision + changed rows
                                 |                                |
                                 +----> replay once on peer <-----+
```

A whole-file restore is different. It can remove the table containing
pending grades without ever firing a row trigger. Test with an unsent
grade in a closed database and a second backend that has never seen the
profile. After rejection, reopen the original, compare the queued packet
and replay it on the phone. A separate local profile must still accept
a normal Anki backup.

## December 15 writer audit

The release relay and native addon passed 260 tests with Chrome enabled,
including stock Anki archive checks. No tests in this run were skipped.
The audit covered the current host commands and the shared Rust implementation.
Physical device behavior is tracked separately.

The [command inventory](commands.md) lists both reads and writes. For this
audit a temporary Node preload recorded successful calls to the native
`CollectionBackend` methods by name, test file and whether the handle had
completed `OrbitSync.enable`. Asynchronous calls counted after resolution.
The trace recorded nested action names but no arguments or collection data.

| Boundary                                                                                   | Observed | How to interpret it                                                                                          |
| ------------------------------------------------------------------------------------------ | -------: | ------------------------------------------------------------------------------------------------------------ |
| Open or replace collection through repair and generated media, the first 14 inventory rows |    67/67 | 65 ran on an enabled collection. Opening necessarily precedes enable. The media journal uses its own handle. |
| OrbitSync actions                                                                          |    37/37 | Includes private receipts, recovery and remote application. These must not generate extra local edits.       |
| OrbitMedia actions                                                                         |    11/11 | Includes the separate seed, transfer, conflict and working file paths.                                       |

A trace only establishes reachability. The [row comparisons](audit.ts)
and tests below check effects. For example, [deck selection](../review-scope.test.ts)
ran on a paired collection, while the package fixture also selected a deck
on a private source. [Mobile deck export](../writer-transfer.test.ts)
preserved a pending review, its receipt and the original packet through
replay. [Sharing a recording](../media-history.test.ts) left both versions
intact after the share copy was deleted. The [legacy service test](../writer-replacement.test.ts)
confirmed that a paired profile rejected Anki sync before any network request.

The manual dispatch review found no additional live collection writer in
the current hosts. The [renderer worker](../../../../packages/anki-renderer/src/node/collection/owner.ts)
selects a method on its service object. Its [desktop initialization caller](../../../desktop/src/profile-initialize.ts)
only opens and closes a new profile. On iOS the [Swift backend](../../../mobile/modules/orbit-anki/ios/Backend.swift)
owns the C call. The [Rust entry point](../../../../packages/anki-core/native/src/ios.rs)
forwards database commands to the same SQL bridge as Node and other commands
to the shared JSON dispatcher. The dynamic dispatch limitations below are
reasons to repeat this review when a host changes.

Run the behavioral suite from the repository root in Bash or Zsh after
building the release relay, addon and production web app. The trace was a
one-time cross-check. The inventory and dispatch tests run with the suite.

```sh
export ORBIT_SYNC_BROWSER=1 ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
node --test --test-concurrency=3 \
  apps/sync/test/writer-*.test.ts \
  apps/sync/test/{library,grade-command,edit-command,review-undo,local-changes,study-sets,worker-study-sets}.test.ts \
  apps/sync/test/{review-time,review-receipts,conflicts,attachment-jobs,initial-media,media-history,media-removal}.test.ts \
  apps/sync/test/{media-cleanup,seed-cleanup,recover-link,recovery-integrity,review-branch,worker-shelf-recovery}.test.ts \
  apps/sync/test/{media-priority,review-scope,fragments,replica-inspection,recover-cursor,review-watch}.test.ts \
  apps/sync/test/{grade-receipts,restored-receipts,field-layout,field-compatibility,preset-membership,preset-compatibility,offline-scenario,export}.test.ts
```

## Writer coverage

| Writer or boundary   | Evidence                                                                                                                                                                                                    | What to check                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Anki transactions    | [Row audit](../writer-audit.test.ts)                                                                                                                                                                        | Grade, undo, redo, note edits, tags, flags, deletion, deck rename, FSRS presets and library preferences.                  |
| Browser commands     | [Bulk cards and tags](../writer-browser.test.ts)                                                                                                                                                            | Move and undo, flag, suspend and bury mixed selections. Check tag branches, note membership and cleanup.                  |
| Manual scheduling    | [Bulk actions, undo and races](../writer-schedule.test.ts)                                                                                                                                                  | Compare due dates, counts and history. Reject stale selections and check that a losing batch leaves no partial grade.     |
| Deck branches        | [Moves and custom study](../writer-deck.test.ts)                                                                                                                                                            | Check child paths, limit extensions, temporary membership and undo.                                                       |
| Deck deletion        | [Confirmation, borrowing and undo](../writer-deletion.test.ts) and [iOS note and deck previews](../../../mobile/modules/orbit-anki/tests/DeletionTests.swift)                                               | Reject a preview after a downloaded grade or edit. Check both server orders when the grade is still offline.              |
| Preferences          | [Local graph and script settings](../writer-preferences.test.ts)                                                                                                                                            | Only the study-day cutoff and learn-ahead interval in this save travel. Check private values after reopening.             |
| Batch optimization   | [Staging, save and retry](../writer-optimization.test.ts)                                                                                                                                                   | Keep the preview private. Verify fitted parameters, unchanged due dates, undo and redo on both devices.                   |
| Scheduling presets   | [Reschedule and undo](../writer-preset.test.ts), [assignments](../preset-membership.test.ts) and [older writes](../preset-compatibility.test.ts)                                                            | Keep grades separate from rescheduling history. Reject a stale batch and preserve every preset reference through restart. |
| Study queues         | [Day changes and filtered decks](../writer-queue.test.ts)                                                                                                                                                   | Restore each buried card independently. Compare membership after building, emptying and rebuilding a filtered deck.       |
| Native SQL bridge    | [Node](../writer-sql.test.ts) and [Swift](../../../mobile/modules/orbit-anki/tests/SQLCaptureTests.swift)                                                                                                   | Commit before restart, preserve statement boundaries, roll back on failure and keep private configuration local.          |
| Repair               | [Database check](../writer-repair.test.ts)                                                                                                                                                                  | Move invalid note, card and history IDs together. Preserve the links and notify views of both IDs.                        |
| Field identity       | [Races and restart](../field-layout.test.ts), [older packets](../field-compatibility.test.ts) and [conversion](../field-conversion.test.ts)                                                                 | Swap fields with identical text. Stop at each cursor and check the labels and values together.                            |
| Editor               | [Restore, clone, delete and replace](../writer-editor.test.ts)                                                                                                                                              | Undo removal of a graded sibling. Compare equal and distinct values and limit bulk replacements to the selected notes.    |
| Card cleanup         | [Empty notes and undo](../writer-repair.test.ts)                                                                                                                                                            | Keep the last card when requested. Verify the original ID and review after undo.                                          |
| Media repair         | [Collision, rollback, retry, trash and restore](../writer-media.test.ts) and [local-only check](../../../../packages/collection/test/native-maintenance.test.ts)                                            | Read the bytes addressed by the peer's new reference after repair, including when a different file owns the obvious name. |
| Note type conversion | [Mapping, cloze, offline edits and undo](../writer-conversion.test.ts)                                                                                                                                      | Keep the review on the mapped card. Never publish half of a conversion that lost to a field edit.                         |
| Templates and fields | [Field order](../writer-audit.test.ts) and [failed template swap](../writer-parts.test.ts)                                                                                                                  | Free the old names before installing new positions. Roll back the whole operation if a replacement fails.                 |
| Schema conversion    | [Schema checks](../writer-schema.test.ts) and [archives](../export.test.ts)                                                                                                                                 | Reject in-place conversion of a replica. Upgrade and downgrade ordinary files and export a stripped copy.                 |
| Bulk import          | [Mapped text and deck packages](../writer-transfer.test.ts), [row audit](../writer-audit.test.ts) and [fragment tests](../fragments.test.ts)                                                                | Check every imported row and publish only after the last fragment.                                                        |
| Study sets           | [Row audit](../writer-audit.test.ts) and [migration](../study-sets.test.ts)                                                                                                                                 | Replicate membership, title and deletion separately from the cards.                                                       |
| File replacement     | [Native paths](../writer-replacement.test.ts), [desktop rollback](../../../desktop/test/collection-install.test.ts) and [archives](../../../../packages/anki-renderer/test/full-collection-package.test.ts) | Reject a paired target and a private incoming queue before changing the database or media.                                |
| Conflict resolution  | [Row audit](../writer-conflict.test.ts), [recovery](../conflicts.test.ts) and [branches](../review-branch.test.ts)                                                                                          | Check the winning schedule, compensating rows and decision together.                                                      |
| Attachment writes    | [Jobs](../attachment-jobs.test.ts) and [offline scenarios](../offline-scenario.test.ts)                                                                                                                     | Check the saved bytes, note references and retry behavior separately from collection rows.                                |

The inventory test checks every upstream table and the three capture triggers
on each shared table after reopen. File clocks in `col`, local UI settings,
Time Machine and device queues are private. Sidecar files and media use
separate tests. An external SQLite connection has no access to the paired
owner's temporary triggers and cannot safely edit this database.

## Keeping the inventory current

The [command table](commands.md) groups the app's native calls by host
and review area. [The inventory test](../writer-inventory.test.ts) compares
it with quoted RPC names in the collection, renderer, core, desktop, API and iOS sources,
plus the two Rust request enums. When a command moves to a new host, check
how that host opens the collection and records writes before updating the
table. A label can match an RPC name. Computed names and direct SQL can
escape this scan entirely.

The [dispatch checks](../writer-dispatch.test.ts) follow the next layer.
The [desktop scan](desktop-sites.ts) asks TypeScript which declaration
supplied each call's signature. The [binding resolver](desktop-bindings.ts)
also follows declarations, destructuring and object properties back to the
collection. The [assignment index](desktop-assignments.ts) finds later
replacements of local variables and named object properties, even if a
closure appears before the assignment. For example, a write to
`adapter["send"]` can change what a later `adapter.send(sql)` does.
The same applies to `Object.assign(adapter, { send })` and
`Reflect.set(adapter, "send", send)`. When TypeScript narrows the key
to a union such as `"send" | "save"`, the audit checks both properties.
For a runtime string, the audit checks every declared property on the
receiver whose name can match. For example, a key of type `save${string}`
can install a writer on `saveNote` but cannot install it on `cancel`.
Undeclared dictionary entries, custom setters and opaque callbacks still
need manual review.
TypeScript may share a property declaration across instances of an
interface, so check the actual receiver when reviewing a match. Review
all branches because the scan cannot predict when the closure will run.
Count a given operation once per call site. The
[call resolver](desktop-target.ts) restores arguments supplied earlier
through `bind` and handles `call`, `apply` and direct Reflect calls. An
unresolved key on a known native receiver gets a review entry of its own.

```text
const { query: run } = core
run(sql) -> TypeScript signature -> CoreCollection.query -> review SQL

const send: Dispatch = core.invoke
send.call(core, method, input)
       |           |
       |           +-> first real argument is method
       +-> send -> core.invoke -> review dynamic command
```

The [alias tests](../writer-aliases.test.ts) check both the review list
and the data. A bound SQL update and an indirect note command each run
against temporary replicas. Reject the journal insert, confirm the original
rows remain intact, then retry and check the peer after relay replay.

A study-set edit opens its own transaction. It must use the same capture
hook as a normal scheduler write so the worker sees a committed change.
The [journal tests](../local-changes.test.ts) check rollback and coalescing
of large membership edits into one library refresh. The [owner tests](../worker-study-sets.test.ts)
check that canceling a preview, rejecting a stale edit or adding a member
twice leaves the relay asleep. Clearing private history refreshes the
workspace only when rows were actually removed.

Review raw calls even if a JSON call already uses the same command name.
The filtered deck editor hashes the raw reply to reject stale saves.
The two import paths decode raw results after writing notes and cards.
See [queue tests](../writer-queue.test.ts) and [import tests](../writer-transfer.test.ts).

On iOS the collection forwards literal RPC names and SQL through a single
handle. Bind runtime values separately. [Collection.perform](../../../mobile/modules/orbit-anki/ios/Collection.swift)
checks the Rust outbox after a successful command while a poll is waiting.
A saved method reference can edit a study set without going through the
editor. The [Swift bridge tests](../../../mobile/modules/orbit-anki/tests/SQLCaptureTests.swift)
keep a poll open across a read and a failed journal insert, then check that
the retry interrupts the poll and replays on a second collection.

The other variable SQL argument in `filterValues` chooses one of four
catalog SELECTs. Open-ended keys, opaque sources passed to `Object.assign`, destructuring after
property replacement, opaque callbacks passed between
functions, computed Swift calls and changes inside an existing helper
can still escape static review. Even a SELECT
can call a function with side effects. Compare committed rows with replay.

When reviewing a new database handle, identify the file it can change.

- The live collection uses native capture. The desktop full-sync request
  updates Anki's local schema timestamps. Connection pragmas control
  locking and journaling. Neither changes a shared study record.
- The local study shelf and Anki media index use separate files. A
  paired study set goes through the shared native writer.
- Comparison, migration, simulation, rotation and package preparation
  can alter a private copy. In particular the metadata reader can rewrite
  collations. Verify the caller made a copy before passing a path to it.

The behavioral checks cover writes that a command inventory can miss.

- [Direct SQL](../writer-sql.test.ts) covers a deck whose ID SQLite assigns
  during insertion. A before trigger can only see a placeholder for that ID.
  A second case replaces a deck by name, which can silently delete a different
  ID. Compare both keys and the final spelling on the peer. Verify that an
  ignored collision leaves the upload queue empty.

- [Applying an exact study patch](../writer-study-patch.test.ts) can suspend
  one card and restore another. The [scheduler command](../../../../packages/anki-core/native/patches/study_patch.rs)
  saves both in one transaction. Force an error during restore, then another
  during capture. In each case the rows and upload queue must stay unchanged.
  A retry from the same preview should send one packet, and one undo should
  reverse both changes. The [local iOS test](../../../mobile/modules/orbit-anki/tests/StudyPatchTests.swift)
  checks retry and history with no relay configured.
  When the user keeps the imported list, the [set writer](../../../../packages/anki-core/native/src/sync/sets/patch.rs)
  joins the same save. Fail the card update, membership insert or upload
  separately. Check that no deleted list appears. Race a grade in both
  orders and verify the losing operation leaves no partial rows. Undo
  after a successful save reverses scheduling and keeps the named list.
- [Rendering a formula](../writer-media.test.ts) can write a file without
  editing a note. Check the downloaded bytes and the empty collection queue.
- [Desktop tag and history commands](../writer-dynamic.test.ts) choose
  their native method at runtime. Fail the upload queue insert after the
  note changes. Check the collection, pending rows and separate Time Machine
  log before retrying. Anki clears both history stacks on rollback, so
  reject stale menu actions and replay the user's intent as a fresh edit.
  Verify the peer after that edit and each subsequent undo and redo.
- The [iOS editor](../../../mobile/modules/orbit-anki/tests/EditRollbackTests.swift)
  fails the packet insert and receipt insert separately. Reopen before
  retrying and verify that duplicate submissions produce one packet per
  save. The [local-only test](../../../mobile/modules/orbit-anki/tests/LocalOnlyTests.swift)
  exercises the same editor without a server.
- [Saved filters](../writer-audit.test.ts) exercise both configuration
  commands. [Filtered decks](../writer-queue.test.ts) exercise empty and
  rebuild. Reject the first packet, compare all shared rows, then retry
  and compare the peer.

Include both equal and distinct values when extending the field tests. Equal text
hides an identity change from a comparison by position alone.
