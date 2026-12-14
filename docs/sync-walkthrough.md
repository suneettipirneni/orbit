# Follow one answer through Orbit Sync

Start with a phone and a Mac that have already paired. Each has a local copy of the same collection, called a **replica**. Imagine both devices have applied the first 41 changes. That saved position is the **cursor**. The phone goes offline and you tap **Good**.

```text
Phone                              Relay                         Mac
cursor 41                          log ends at 41                cursor 41
   |
   +-- save answer A locally
   +-- show the next card
   |
   |   ... still offline ...                                    can study too
   |
   +-- reconnect, send A --------> compare versions
                                   record A at 42
   +-- receive decision 42 <------+----------------------------> apply 42
   +-- retire A, save cursor 42                                  save cursor 42
```

The arrows show one possible order. Either device can receive the decision first.

## 1. What did the tap save?

A grade changes when the card is due, adds a history entry and updates study totals. The [capture hook](../packages/anki-core/native/prepare-orbit-sync.ts) calls the [journal](../packages/anki-core/native/src/sync/journal.rs) before the local database finishes saving. It also records an encrypted description of the change in a queue called the **outbox**. If saving that queue entry fails, the database rolls back the grade too.

This is the first point where the answer can survive a restart. A prediction drawn on screen before a database write finishes is called an **optimistic update**. It can improve responsiveness, but it disappears with the process. See [what survives two outages and several restarts](../apps/sync/test/offline.test.ts).

## 2. Why can the user keep reviewing?

The [TypeScript client](../packages/sync-client/src/index.ts) separates local commands from the [background session](../packages/sync-client/src/session.ts). On a failed connection the session waits progressively longer between attempts. Saving another grade does not restart that timer. [Swift on iOS](../apps/mobile/modules/orbit-anki/ios/OrbitSync.swift) and the [desktop and web collection owner](../packages/collection/src/native/orbit-sync.ts) give local commands time between small batches of incoming changes.

In React, [useLiveQuery](../packages/react-hooks/src/use-live-query.ts) can suspend while the first **local** read completes. Once the [resource](../packages/sync-client/src/resource.ts) has a value, React reads it synchronously through `useSyncExternalStore`. A refresh leaves that value visible. [Snapshot and rollback tests](../packages/sync-client/test/client.test.js) exercise these guarantees. The [plain browser test](../apps/sync/test/client-esm.test.ts) uses the client without React.

## 3. What if both devices answered the card?

The server has a numbered list of changes, called the **log**. It also remembers the most recent accepted edit for each independently editable value. That edit's ID is the **version** of that value. The card's version might be P even though the whole collection is at position 41.

```text
Both devices saw version P of the schedule.

Mac sends B based on P first     -> log 42   accepted   schedule version B
Phone sends A based on P second  -> log 43   conflict   schedule version B
```

Both devices read both positions. Only B counts toward the active schedule. The phone's answer A stays available for comparison. If a later phone answer depended on A, it belongs with that alternative. See the [server comparison](../apps/sync/src/authority.rs), [local reconciliation](../packages/anki-core/native/src/sync/reconcile.rs) and [linked answer tests](../apps/sync/test/review-branch.test.ts).

The relay compares opaque IDs and declared versions. It cannot read the rating or compute the next interval. The device [checks the claims against the decrypted changes](../packages/anki-core/native/src/sync/versions.rs). Independent note fields can have separate versions. The [authority tests](../apps/sync/test/authority.test.ts) show why editing the front and back can both succeed.

### What if a change arrives while I'm still typing?

Imagine the phone editor opened a note with front A and back B. You type C on the back. Before you save, the Mac changes the front to X and the phone receives it. The local database now has X and B. Saving the whole form as A and C would undo the Mac edit, and the server would see a valid edit based on the latest version.

The [iOS editor](../apps/mobile/modules/orbit-anki/ios/NoteEditing.swift) remembers a fingerprint of each value from when the form opened. It can tell you left the front alone, so it saves X and C. If the Mac changed the back too, you choose between the two versions before either edit is replaced. [Paired editor tests](../apps/mobile/modules/orbit-anki/tests/EditorSyncTests.swift) cover another edit arriving during that choice.

## 4. Why is a sent grade still waiting?

In the first example the relay may store A at 42 and the connection may break before the phone sees the reply. The phone sends the same ID and encrypted bytes again. The [relay log](../apps/sync/src/log.rs) recognizes the retry. Seeing A in the ordered stream is called an **echo**. The [local apply transaction](../packages/anki-core/native/src/sync/apply.rs) records that position and retires the pending operation without grading a second time.

If the server has reached 90 and the phone has only applied through 42, the phone must still ask for 43. The [transfer code](../packages/sync-client/src/relay.ts) explains why it can start another download early without changing that saved position. The [lost reply test](../apps/sync/test/live-writes.test.ts) covers another tap while this is happening.

## 5. What else can go wrong?

| Situation                                               | Where to follow the decision                                                                                                           | Test                                                                   |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Two different cards were graded in the same millisecond | [History row placement](../packages/anki-core/native/src/sync/review_time.rs)                                                          | [Timestamp collisions and undo](../apps/sync/test/review-time.test.ts) |
| A review happened yesterday and arrives today           | [Daily progress](../packages/anki-core/native/patches/daily_progress.rs)                                                               | [Late answers](../apps/sync/test/review-time.test.ts)                  |
| An offline device added a note to a deleted deck        | [Deck versions](../apps/sync/src/authority/containers.rs) and [recovery](../packages/anki-core/native/src/sync/conflicts/additions.rs) | [Restoring a retained note](../apps/sync/test/deck-recovery.test.ts)   |
| A question arrives before its image                     | [Independent media queue](../packages/anki-core/native/src/media/mod.rs)                                                               | [Current card priority](../apps/sync/test/media-priority.test.ts)      |
| A device has never seen the collection                  | [Pairing and initial copy](../apps/sync/join.ts)                                                                                       | [Mac and iOS exchange](../apps/sync/test/ios.test.ts)                  |

For the API, start with the [client examples](../packages/sync-client/README.md). For the full design, see [Orbit Sync](sync-engine.md).
