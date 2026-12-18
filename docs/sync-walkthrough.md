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

## Before the first tap, which copy is open?

Pairing gives each device a copy of the same starting collection. Think of
a deck already present on both devices when you pair. If you rename it,
the relay records the rename. It has no earlier “create deck” entry to send
if a device loses its database. Even a perfect list of later changes needs
the original starting point.

```text
Initial copy        Later changes             Result
deck 17, "Plants" + rename 17 to "Botany" -> deck 17, "Botany"
empty database    + rename 17 to "Botany" -> which deck is 17?
```

The [iOS opener](../apps/mobile/modules/orbit-anki/ios/OpenProfile.swift)
and [desktop and web owner](../packages/collection/src/native/replica-files.ts)
check the files before the database engine can create replacements. A missing
media folder matters for the same reason. The scanner remembers which files
were present. Recreating an empty folder could tell every other device that
the user deleted all of them. See the [restore test](../apps/sync/test/profile-recovery.test.ts)
for a grade saved just before the files go missing.

After the files pass that check, both hosts ask the [native engine](../packages/anki-core/native/src/sync/replica/inspection.rs)
to inspect the database before opening it for writes. The cursor tells the
device which changes it has already applied. The outbox holds local changes
the device still needs to send or confirm. A backup can lose either one.

```text
Database evidence                         With link       Without link
No private sync objects                   stop            open locally
Stream identity, cursor and outbox        verify key      stop
Only part of the pairing survives         stop            stop
```

A missing cursor cannot safely be replaced with zero. A missing outbox
cannot safely be treated as an empty queue. Restore the original paired
collection and its matching keys together. The [recovery test](../apps/sync/test/replica-inspection.test.ts)
checks that an offline grade keeps its original encrypted bytes through a
failed open and reaches the other device once the stream is restored.

## 1. What did the tap save?

A grade changes when the card is due, adds a history entry and updates study totals. The [capture hook](../packages/anki-core/native/prepare-orbit-sync.ts) calls the [journal](../packages/anki-core/native/src/sync/journal.rs) before the local database finishes saving. The journal finds the rows touched by this grade and saves their original values. The [outbox](../packages/anki-core/native/src/sync/outbox.rs) encrypts the changes together and queues them in the same transaction. If saving the queue entry fails, the database rolls back the grade too.

```text
one grade      card + history + deck totals   -> one decision
one day change card A restored                -> one decision
               card B restored                -> another decision
```

Why split the second case? A grade and its history have to agree. Two hidden cards waking up on the same morning can be checked independently. If the phone has already graded A, the server can decline A's stale restore while still allowing B to return to the queue. The local save remains atomic in both cases.

This is the first point where the answer can survive a restart. A prediction drawn on screen before a database write finishes is called an **optimistic update**. It can improve responsiveness, but it disappears with the process. See [what survives two outages and several restarts](../apps/sync/test/offline.test.ts).

### What if I tap Good and never get a reply?

A paired phone has two conversations, even if it starts offline.
The screen asks a local collection owner to save your answer. Later
the owner sends an encrypted operation to the relay. A reply can get
lost in either conversation.

```text
Screen                Collection owner                      Relay
  |--- ticket T ----->|                                       |
  |                   | save grade + receipt T + packet P     |
  |    X--- reply ----|                                       |
  |--- lookup T ----->|                                       |
  |<--- saved P ------|                                       |
  |                   |------- reconnect and send P --------->|
  |                   |<------ echo P at position 42 ---------|
  |                   | retire P from outbox, keep receipt T  |
```

A ticket names one showing of one question. If the same card comes
back in ten minutes, the new question gets a different ticket. The
[receipt](../packages/anki-core/native/src/sync/grade_commands.rs)
connects that original ticket to the encrypted operation. A failed
receipt write rolls back the whole grade.

The [shared client](../packages/sync-client/src/commands/receipt.ts) asks about the
same ticket after a failure. A matching receipt lets the UI continue.
If the owner is unavailable or has no match, the caller sees the original
error. The client never guesses from the next card or resubmits an answer.
A reopened owner can look up the ticket, but its new undo stack cannot
authorize undoing the old answer. The [worker test](../apps/sync/test/grade-command.test.ts)
closes the owner before passing the grade result to the session.

A saved grade can still lose to a competing answer on another device.
Use the session's current history to decide which answers count. Looking
up T only tells us that this particular tap reached local storage.

### What if the app dies while saving the grade?

A grade changes several things at once. The next due date moves, a row
appears in review history, the daily deck count changes, and an encrypted
operation waits to upload. The receipt ties the original tap to that
operation. SQLite must make the whole group durable together. If only the
due date survived, the card could disappear from today's queue on one
device while still looking unanswered on another.

```text
               schedule + history + deck + packet + receipt
                                  |
                 stop A ----------+  SQLite can still roll back
                                  |
                         commit in the WAL
                                  |
                 stop B ----------+  SQLite can recover the grade
                                  |
                           answer the app
```

The write-ahead log (WAL) records database changes before SQLite copies
them into the main file. A new process can recover a committed change
from that log even if the original process never sent its reply.

The [crash test](../apps/sync/test/commit/restart.test.ts) uses separate
[Node](../apps/sync/test/commit/grade-writer.ts) and
[Swift](../apps/sync/test/commit/GradeWriter.swift) processes. Only the
[test build](../packages/anki-core/native/src/sync/grade_commands/commit_probe.rs)
installs SQLite callbacks. The [commit hook](https://sqlite.org/c3ref/commit_hook.html)
can still veto the transaction at A. The [WAL hook](https://sqlite.org/c3ref/wal_hook.html)
runs after commit at B. Each test kills its own writer at one of those
points, then opens the same folder again.

- **A** should match the untouched starting collection, with no receipt
  or outgoing grade. Reconnecting must leave both devices unchanged.
- **B** should have one matching receipt and queued grade. Reconnecting
  must leave exactly one review on each device. The original receipt
  remains local even after the queue drains.

Run `bash apps/sync/verify-mac.sh` with the test simulator configured.
To repeat just these four cases after a full build, use
`bash apps/sync/test/commit/run.sh` with the same `ORBIT_SYNC_SIMULATOR`.
The tests model process death. Power loss and a failing storage device
can have different failure modes.

### What if someone edited the note before I retried?

Suppose the Mac saves a note and loses the reply. The phone can still see
the change through sync, correct it, and send it back before the Mac
editor reconnects. The current text cannot tell the editor what happened.

```text
Mac editor            Mac collection             Phone
save "Planet", T ---> write "Planet" + T
                    X reply lost
                      send encrypted edit ------> read "Planet"
                      apply "Mercury" <---------- save "Mercury"
                      restart owner
was T saved? -------> look up T
yes <---------------- return receipt             still "Mercury"
```

The [editor](../packages/collection/src/native/edit-receipt.ts) hashes the
original inputs, including the version that was on screen when editing
started. A hash is a short fingerprint. The [local database](../packages/anki-core/native/src/sync/edit_commands.rs)
stores it alongside the ticket so the owner can distinguish three cases.

| Lookup                                 | What the owner does                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| Ticket and fingerprint match           | Returns the earlier success. The current text stays intact.                         |
| Ticket exists with another fingerprint | Rejects the reused ticket. The new draft has never been acknowledged.               |
| No ticket found                        | Reports no proof of success. A new submission must pass the normal revision checks. |

A deck move also records the path Anki actually saved. That lets the
organizer finish the original action even after a second rename. A
restart clears the undo stack, so that receipt cannot offer Undo.

The editor keeps the ticket while the draft is open. A paired collection
persists the receipt, so the editor can ask again after the owner restarts.
Closing the editor discards its in-memory retry information. These receipts do not restore unsaved
drafts. The [two-device test](../apps/sync/test/edit-command.test.ts)
and [iOS test](../apps/mobile/modules/orbit-anki/tests/EditCommandTests.swift)
exercise both kinds of edit after a newer change arrives.

### What if I never turn on sync?

The reviewer and editor still talk to a separate collection owner. If a
reply gets lost after a save, the screen asks that owner about the ticket.

```text
Grade a card, save a note or rename a deck
   |
   +-- local only --> saved change + temporary receipt
   |                  close collection --> change remains, proof expires
   |
   +-- paired ------> saved change + durable receipt + encrypted operation
                      close collection --> all three survive
```

The [local receipt store](../packages/anki-core/native/src/sync/command_receipts.rs)
keeps the latest 128 ticketed grades and, separately, 128 note edits and
deck renames combined. Saving many notes cannot evict a grade ticket.
SQLite rolls back the change and any receipt eviction together on failure.
Closing the collection, pairing it or evicting a ticket ends that proof.
If the outcome is unknown, keep the original error. Guessing from the
current card could count the same tap twice.

A [grade receipt](../apps/sync/test/local-grade.test.ts) confirms that a
particular answer was saved once. Even after undo, a retry with the same
ticket must never apply it again. Undo still requires the matching current
step. A local grade has no upload ID because there is nothing to send.

The [browser check](../apps/sync/test/local-only.test.ts) drops the success
replies after commit. Both screens recover without an account or relay.
A paired collection that has yet to load its key cannot use this fallback.

## 2. Why can the user keep reviewing?

The [TypeScript client](../packages/sync-client/src/index.ts) separates local commands from the [background session](../packages/sync-client/src/session/channel.ts). On a failed connection the session waits progressively longer between attempts. Saving another grade does not restart that timer. [Swift on iOS](../apps/mobile/modules/orbit-anki/ios/ExpoCollection.swift) and the [desktop and web collection owner](../packages/collection/src/native/orbit-sync.ts) give local commands time between small batches of incoming changes.

In React, [useLiveQuery](../packages/sync-client/src/react/use-live-query.ts) can suspend while the first **local** read completes. Once the [resource](../packages/sync-client/src/queries/resource.ts) has a value, React reads it synchronously through `useSyncExternalStore`. A refresh leaves that value visible. [Snapshot and rollback tests](../packages/sync-client/test/client.test.js) exercise these guarantees. The [plain browser test](../apps/sync/test/client-esm.test.ts) uses the client without React.

### Does catching up rebuild the card I'm looking at?

Suppose you studied Astronomy on your phone yesterday. Today you're
reviewing French on your Mac. The Mac saves your first grade immediately
and moves to the second question. Then one batch arrives from the relay.

```text
Ordered change             What changes on the Mac?
41  Astronomy grade   -->  a different card and its deck totals
42  your French grade -->  the pending upload clears, same visible card
                         ---------------------------------------------
                           refresh the library, keep the French question
```

The [native owner](../packages/anki-core/native/src/sync/group.rs) tracks
each change separately. A receipt can advance the sync position without
changing a single visible row. Only committed changes to visible rows
contribute to the [deck check](../packages/anki-core/native/src/sync/review_scope.rs).
That distinction matters when a receipt shares a batch with an unrelated
grade. Otherwise the mere presence of a French receipt could make the app
ask the scheduler for the same question all over again.

Two decks under the same parent can share a daily limit. A grade in
French::Verbs can affect French::Nouns, even when the cards differ.
[The scheduler](../packages/anki-core/native/patches/review_undo.rs)
rechecks the queue in that case. It also rechecks if an incoming decision
changes the current answer or makes an earlier grade unavailable to undo.
[These tests](../apps/sync/test/review-scope.test.ts) exercise separate
deck trees, parent and child decks, and a receipt beside a peer grade.

### When will an open library reflect the answer?

A laptop with the same collection usually has a request waiting at the server.
As soon as the server records a decision, it can return that request. The laptop
checks the encrypted change and commits it before notifying React.

```text
                      local read A
                       +---------+
Mac receives rename -->|         |  result already stale, discard
Mac receives grade -------->|    |
                                 +---- local read B ----+
React shows            old name, old total              new name, new total
```

Why discard A? A redraw showing a new name with yesterday's review count could
make a student wonder whether the grade got lost. A second local read covers
both edits. The old screen stays usable while it runs. A [browser test](../apps/sync/test/live-library.test.ts)
controls exactly when each local read returns.

[The React hook](../packages/sync-client/README.md#from-a-peer-edit-to-a-react-render)
can subscribe to just one number. The library itself also tracks whether
the whole-collection chart needs to be rebuilt. A deck rename by itself
keeps the chart, while a grade or a study-day change refreshes it.

## 3. What if both devices answered the card?

The server has a numbered list of changes, called the **log**. It also remembers the most recent accepted edit for each independently editable value. That edit's ID is the **version** of that value. The card's version might be P even though the whole collection is at position 41.

```text
Both devices saw version P of the schedule.

Mac sends B based on P first     -> log 42   accepted   schedule version B
Phone sends A based on P second  -> log 43   conflict   schedule version B
```

Both devices read both positions. Only B counts toward the active schedule. The phone's answer A stays available for comparison. If a later phone answer depended on A, it belongs with that alternative. See the [server comparison](../packages/sync-engine/src/authority.rs), [local reconciliation](../packages/anki-core/native/src/sync/reconcile.rs) and [linked answer tests](../apps/sync/test/review-branch.test.ts).

The relay compares opaque IDs and declared versions. It cannot read the rating or compute the next interval. The device [checks the claims against the decrypted changes](../packages/anki-core/native/src/sync/versions/verify.rs).
The [edit rules](../packages/anki-core/native/src/sync/versions/policy.rs) explain
why a flag can replace another flag while a grade needs the exact schedule
it started from. The [SQLite writer](../packages/anki-core/native/src/sync/versions.rs)
checks that schedule's parent again when committing the change. Independent
note fields can have separate versions. The [authority tests](../apps/sync/test/authority.test.ts) show why editing the front and back can both succeed.

What if one edit touches three cards and the phone has seen only two of
their previous versions? The [batch test](../apps/sync/test/version-parents.test.ts)
delivers exactly that case. The phone rolls back the entire batch, including
its receipt. Once the missing edit arrives, it can retry the same batch
without skipping a card or advancing the sync position twice.

### Where does the phone's answer go?

Open the card's review history and choose **Compare answers**. Suppose the Mac answered **Easy**. The phone answered **Again** and, when the same card came back a minute later, **Good**. These last two answers form a **branch** because the phone could only see the second question after choosing Again.

```text
                          +-- Easy             active history (one review)
previous card schedule ---+
                          +-- Again -> Good    saved alternative (one comparison)
```

The [local card index](../packages/anki-core/native/src/sync/conflicts/by_card.rs) finds this card's alternatives before paging through them. That lets you find an old grade even if a hundred more recent edits need attention. The [history view](../apps/web/src/components/card-info/review-activity.tsx) counts only the active rows. Otherwise it would report three reviews and display a schedule that no device actually followed.

**Keep current** leaves Easy active. When **Restore retained** is available, it replaces Easy with Again and Good together. The review total becomes two and the next interval comes from Good. Orbit saves the choice locally and queues it for the relay. If another answer has already changed the schedule, the [version check](../packages/anki-core/native/src/sync/conflicts.rs) can stop the swap locally or the relay can reject the pending choice. Reopen the comparison to see the latest history. The [two-device browser test](../apps/sync/test/review-branch-browser.test.ts) walks through the successful swap.

### What if both devices edit the same note offline?

A Basic note has two fields. The Mac corrects the question and the phone
expands the answer. Both devices save their own full row. The relay can
compare [opaque labels for the fields](../packages/anki-core/native/src/sync/versions/resources.rs)
without reading either value.

```text
                            question           answer
starting copy               Star?              Sun
Mac writes field 0          Closest star?      Sun
phone writes field 1        Star?              The Sun
after replay on both        Closest star?      The Sun
```

The relay accepts both changes because the fields have separate versions.
The [merge code](../packages/anki-core/native/src/sync/merge.rs) compares
each sender's old and new values. It leaves the question alone when applying
the phone's change. The [two-device test](../apps/sync/test/note-fields.test.ts)
also tries the opposite order and drops a reply. If both writers had changed
the question from the same starting version, the relay would retain the
later submission [for comparison](../apps/sync/test/conflicts.test.ts).

### What if a change arrives while I'm still typing?

Imagine the phone editor opened a note with front A and back B. You type C on the back. Before you save, the Mac changes the front to X and the phone receives it. The local database now has X and B. Saving the whole form as A and C would undo the Mac edit, and the server would see a valid edit based on the latest version.

The [shared editor](../packages/study-sync/src/editor.ts) compares your draft with the original and current notes. It can tell you left the front alone, so it saves X and C. If the Mac changed the back too, you choose between the two versions. The [iOS store](../apps/mobile/modules/orbit-anki/ios/NoteEditing.swift) checks the revision again on every save. [Editor tests](../packages/study-sync/test/editor.test.ts) cover another edit arriving during a retry.

## 4. Why is a sent grade still waiting?

In the first example the relay may store A at 42 and the connection may break before the phone sees the reply. The phone sends the same ID and encrypted bytes again. The [relay write transaction](../packages/sync-engine/src/log/append.rs) recognizes the retry. Seeing A in the ordered stream is called an **echo**. The [local apply transaction](../packages/anki-core/native/src/sync/apply.rs) records that position and retires the pending operation without grading a second time.

### Did my last answer reach the server?

Suppose you answered two cards on the train. Your phone saved both grades
and then went offline. The next time it connects, the server stores both, but
the phone loses the reply. The **pending count** still reads two. To check a
specific grade, use its operation ID from the local receipt.

```text
phone's local evidence        first grade A      second grade B
after closing offline         queued             queued
after losing the reply        queued             queued
after replay through 42       recorded at 42     queued
after replay through 43       recorded at 42     recorded at 43
```

[The client](../packages/sync-client/src/commands/upload.ts) can confirm A
while B is still waiting. [The database lookup](../packages/anki-core/native/src/sync/outbox.rs)
uses the original operation ID, so restart and retry give the same answer.
A missing ID might belong to a different profile. Treat it as unknown.

If you studied the same card on the Mac before the phone reconnected,
both grades can be recorded. Only the chosen grade affects the schedule.
[The offline handoff test](../apps/sync/test/upload-receipt.test.ts)
checks this with one device open at a time.

### Can I switch devices when I finish a session?

The session summary tells you when this device still has changes waiting
for confirmation. You can leave the summary and keep working. If you
plan to study on another device, keep Orbit open and connected until
the notice clears. A paused transfer needs to be resumed. If Orbit asks
you to check sync, the library explains what needs attention.

```text
Grade saved here -> session ends -> summary shows pending work
      |                                      |
      +-> relay records grade -> local echo -+-> notice clears
                                                      |
Other device opens -> reads changes since its last visit -> updates queue
```

The [shared rule](../packages/study-sync/src/review-handoff.ts) checks
pending collection changes across the profile. It can also reflect an edit
made before the session. It does not certify that another device has
downloaded the changes or that all attachments have arrived. A competing
answer can still appear separately for comparison. Local-only profiles
have no upload queue and show no handoff message.

[Web and iOS](../packages/study-sync/src/react.ts) read this status from
the existing sync client. On Mac the [separate summary window](../apps/web/src/components/sync/review-handoff.tsx)
asks the workspace for the current reason and listens for changes. The
workspace keeps sole ownership of transfers. The [desktop test](../apps/sync/test/review-window.test.ts)
reconnects while the summary is open and checks that even an acknowledgment
with no visible card changes clears the message.

### How does the Mac learn that the phone saved a grade?

While the Mac is caught up, the [HTTP handler](../apps/sync/src/http.rs) can hold its request open. It subscribes before checking the latest position. Otherwise a grade arriving between that check and the subscription could go unnoticed until the next poll.

```text
phone uploads A    relay saves A at 42       phone loses its reply
                         |
                         +--> wake Mac --> send page --> apply 42 --> refresh readers

phone retries A    relay finds A at 42       phone receives its echo
                         |
                         +--> no new position, Mac keeps waiting
```

The [log](../packages/sync-engine/src/log.rs) wakes readers only after a successful commit advances the latest position. The [page builder](../packages/sync-engine/src/log/page.rs) then selects the changes that fit in each response. A wake tells the Mac to read the log. Its [local subscribers](../packages/sync-client/src/session/publication.ts) hear about the grade after the Mac saves it. If the Mac is asleep or offline, it picks up from its saved position when it reconnects.

If the server has reached 90 and the phone has only applied through 42, the phone must still ask for 43. The [transfer code](../packages/sync-client/src/relay/pipeline.ts) explains why it can start another download early without changing that saved position. The [lost reply test](../apps/sync/test/live-writes.test.ts) covers another tap while this is happening.

### What happens if the server runs out of space?

Imagine the phone sends an answer and a long note together. SQLite can fit
the answer but needs another page for the note. Orbit puts both writes in
a **transaction**, which means SQLite saves all the writes together or
undoes them together. The server can undo its own writes without touching
the copy on the phone.

```text
Phone queue         Server collection log        Other device
A, note       --->  try A, then note
                    no room, undo both          sees neither
A, note       <---  507 (storage full)
A, note, B          user studies another card
                    owner makes room
Retry sync    --->  commit A, note, B     --->  sees all three in order
empty         <---  phone applies those three decisions
```

The [client](../packages/sync-client/src/session/channel.ts) waits for an explicit
retry or a new session. A Wi-Fi reconnect can't free up space on the server.
If only the recording database reaches its limit, the phone can keep
sending grades through the separate collection log.
[Try both cases](../apps/sync/test/capacity.test.ts).

## 5. What if the server lost a change while I was away?

Imagine you graded a card on your Mac, then renamed a deck. Your phone downloaded both changes before going offline. Someone restored the server from a backup. A different edit filled the missing spot, then the Mac retried the rename. Both lists end with the same rename.

```text
                        row 40        row 41       row 42
Phone remembers         add note  ->  grade    ->  rename
Restored server         add note  ->  edit tag ->  rename
                                       ^
                          Asking for row 43 skips this difference.
```

A **checkpoint** pairs the position with a short fingerprint of all the IDs that led there. Each new ID changes the fingerprint. The [device](../packages/anki-core/native/src/checkpoint.rs) and [server](../packages/sync-engine/src/log/checkpoint.rs) calculate it independently. The server checks the phone's fingerprint before accepting the next batch. In this example it refuses the batch. The phone keeps the grades you saved offline and tells you why sync paused.

There can be two positions to check. Imagine the phone has applied through 42 and the server has already stored its newest grade at 90. The phone can skip uploading that grade again while it downloads rows 43 through 90. If the server loses row 90, checking 42 alone would leave the phone waiting for a grade that will never arrive. That's why the next request also includes the server's receipt for 90. See the [restore tests](../apps/sync/test/checkpoint.test.ts) and [operator recovery steps](../apps/sync/README.md#recover-from-a-history-mismatch).

### What if the IDs match but my phone can't read an edit?

A checkpoint checks the order of IDs. Imagine a backup with the right labels but one damaged envelope. The relay can still list the labels in order. Only a paired device has the key to open each envelope and check the contents.

```text
Server position       41               42                  43
                      rename deck      edit note           my grade
First pass            save and show    cannot verify       leave queued
                           |                |
Local cursor              41 <--------------+ stop here
After repair               +---------> apply edit -------> retire grade
```

The phone can show the new deck name immediately. It also tells you which change it couldn't verify. Skipping 42 would be unsafe. The missing edit might have changed the very question you answered. The phone keeps the old question and your saved answer locally while you [check the problem](../apps/sync/README.md#recover-an-unreadable-encrypted-change).

You can keep studying. A restart or **Retry sync** can send the same grade again. Its ID and encrypted bytes stay the same, so the relay can recognize it. Even if the relay already has the grade at 43, the phone keeps its copy queued until it can apply 42 and read the decision at 43. Follow this sequence in the [browser test](../apps/sync/test/replay-recovery.test.ts) or the [iOS replay test](../apps/mobile/modules/orbit-anki/tests/ReplayRecoveryTests.swift).

### Does a damaged recording stop my reviews?

The two streams have separate saved positions. Imagine a card that shows
a picture on the front and plays a recording on the back.

```text
Attachment log   1 moon.png       2 voice.mp3       3 sun.png
                 install          cannot verify     wait
                     |                  |
                     v                  v
Study screen     show moon        warn about 2
Collection log   41 answer        42 new answer     43 deck rename
                 apply            apply             apply
```

The [Rust reader](../packages/anki-core/native/src/media/receive.rs)
verifies each piece before saving its position. A damaged piece leaves
the attachment cursor at 1. The [shared client](../packages/sync-client/src/relay/delta.ts)
still tells React that the moon picture arrived. After repair, **Retry sync**
starts with the recording. A failed disk write on the phone can also delay
the recording. That error follows the ordinary retry path because it says
nothing about the encrypted bytes on the server.

### What if part of the recording disappears from my phone?

The phone keeps unfinished downloads in a private folder. Imagine it saved
two pieces of a recording, then a restore cut the second piece in half.
The database still remembers both receipts. Asking for the third piece
would leave a hole in the recording.

```text
Server log       1 photo    2 audio A    3 audio B    4 audio C
Phone files        done       saved        half         absent
Read again                    after 2 --------^
Keep proving                             through 3
```

The [repair code](../packages/anki-core/native/src/media/repair.rs) keeps
a bookmark for each unfinished piece. It can ask for B again without
reinstalling the photo or counting an upload twice. The server still
checks history through 3, or through a later preview if one exists, before
accepting offline edits. The phone authenticates B again and replaces
the incomplete bytes. Once C arrives, the phone verifies the entire
recording before a card can play it. The bookmarks disappear with the
completed download.

Older downloads may have no bookmarks. In that case the phone reads
earlier packets in small pages to find the missing pieces. The
[recovery tests](../apps/sync/test/media-repair.test.ts) restart the
phone's media worker during this process.

## 6. Why can I see a picture before all the files arrive?

A card refers to a file by name. The note and the file travel in separate queues, so an old video download cannot hold up today's grades. Imagine the phone is missing the image on the next card. The server can send a **preview**, a copy of the encrypted image packets from further down the list. The device checks that it requested the file, has every piece and can verify the complete image before displaying it.

```text
Media log          1          2         3           4
                   video A    video B   image       sound
Phone has saved    yes        no        preview     no
                   |                                |
                   ask for 2 next                   verify history through 4
```

The [media journal](../packages/anki-core/native/src/media/preview.rs) records two facts together. It has permission to publish the verified image, and it depends on the history that supplied it. On restart the phone still needs the second video piece. It also needs to know the server hasn't lost the image. The server checks both positions before answering. If the history differs, attachment sync pauses while grade sync continues. A [browser test](../apps/sync/test/media-checkpoint.test.ts) follows a grade to the other device during that pause.

### What if two offline notes add a file called chart.png?

Both devices can see an empty folder. A local check for an existing file
would let both notes use the same name, even if one image shows rainfall
and the other shows temperature. Whichever file arrived last would then
appear on both cards.

For a paired profile, the [attachment writer](../packages/anki-renderer/src/node/media/write.ts)
computes a SHA-256 digest while saving the file. It adds the first 32 hex
characters to the filename before returning it to the editor. The editor
stores this name in the note. Here the suffixes are shortened for display.

```text
Device A    chart.png   rainfall     -> chart-18be...png -> rainfall note
Device B    chart.png   temperature  -> chart-a431...png -> temperature note
```

The writer checks the full digest before reusing a file. No server request
is involved. The [two-replica test](../apps/sync/test/media-collision.test.ts)
restarts both authors and sends the notes and files in different orders.

The [paired deck importer](../packages/anki-core/native/patches/import_media.rs)
also hashes each ordinary attachment before Anki rewrites the note fields.
It reads decoded bytes so a legacy deck, a compressed deck and the editor
agree on the same filename. This costs an extra streaming read per file.
If the destination already holds different bytes, the import stops before
saving notes. Local-only imports retain Anki's original naming behavior.

Two decks can also carry different note types with the same name. Each
note points to its type by ID, so the [name resolver](../packages/anki-core/native/src/sync/names.rs)
keeps both IDs and uses relay order to decide which type gets a suffix.
All devices derive the same names without sending those names to the server.

The [template importer](../packages/anki-core/native/patches/template_media.rs)
also looks for literal references such as `_logo.png` in card templates,
browser previews and note type CSS. It updates those references using
the same content names.

Some templates assemble a filename at review time. For example, the name
`_map-{{Back}}.png` depends on what the student is studying. The
[exporter](../packages/anki-renderer/src/node/package/template-files.ts)
reads the selected notes to find the actual names. Copying every file
that starts with `_map-` could accidentally share another deck's images.

The [paired importer](../packages/anki-core/native/patches/dynamic_media.rs)
sorts matching archive entries by name and hashes their names and decoded
content together. The template and every matching file get the same
prefix, so the filename still works when Anki fills in the field.

```text
before import                after import (digest abbreviated)
_map-{{Back}}.png            _orbit-781a_map-{{Back}}.png
_map-Earth.png               _orbit-781a_map-Earth.png
_map-Mars.png                _orbit-781a_map-Mars.png
```

A filename can depend on several fields. For example,
`_preview-{{text:Front}}-{{Back}}-small.png` uses both sides of one note.
The exporter resolves those values together for each selected note.
It never pairs the front of one note with the back of another. The
[selection test](../apps/sync/test/dynamic-media.test.ts) includes an
extra file for that combination and checks it stays out of the archive.

Orbit checks field conditions in two places. A section can hide an
entire reference, or it can change the middle of a filename.

```text
{{#City}}[sound:_city-{{City}}.mp3]{{/City}}
    City = Ottawa   -> _city-Ottawa.mp3
    City = <br>     -> no recording

_map-{{#City}}{{City}}{{/City}}{{^City}}world{{/City}}.png
    City = Ottawa   -> _map-Ottawa.png
    City = <br>     -> _map-world.png
```

The [section scanner](../packages/anki-renderer/src/node/package/template-sections.ts)
uses the same empty-field rule as card rendering. If an image appears
on several faces, any visible reference is enough to include it. A
condition that depends on a card variable such as `c1` may be true for a
sibling card, so the exporter keeps the possible reference. The paired
importer keeps the template expression intact, including the `#` marker.

This applies to generated underscore-prefixed image and sound names with
plain or `text:` fields and a fixed extension. Literal parts use ASCII
letters, digits, dots, dashes and underscores. Static template assets
keep Anki's ordinary export behavior. Custom filters, CSS generation and
arbitrary scripts remain outside this rule.

### Recovering a file changed outside Orbit

If two devices replace the same file while offline, the last complete
version in relay order becomes visible. Every note that uses this name
sees that version. Orbit cannot infer which notes should use the other one.

Open **Saved attachment versions** in the iOS or web library, or under
**Collection media** on desktop. Each change lists the earlier and later
versions. On iOS, choose **Share earlier version** or **Share later version**
and use **Save to Files** to keep a copy. The share sheet receives a verified
temporary copy. Dismissing the sheet removes that copy and leaves the archive
intact. The [shared React hook](../packages/study-sync/src/use-attachment-history.ts)
reads one local page at a time, even when transfers are paused.

Download either copy without changing the collection. A deletion has no
download button. Even after a later deletion, the [local history](../packages/anki-core/native/src/media/history.rs)
keeps both original digests. A download verifies the selected copy against
its digest before sending any bytes. If verification fails, try a device
that received the same changes and still has its copy.

This history covers competing changes, not every edit. It cannot recreate
an attachment that was lost before any device recorded it. Downloading a
copy leaves the original filename and all existing references unchanged.

To use a saved version on one note on iOS, web or desktop, open
**Edit note** and expand **Saved versions** under the field.
Choose **Use earlier version** or **Use later version**. This works with
local images, sound tags and direct audio, video, source and object
references. The [shared field parser](../packages/study-sync/src/field-attachments.ts)
changes the filename in the original HTML. It preserves captions, URL
fragments and unrelated markup. Files computed by scripts are outside
this lookup.
Every use in that field changes together. Other fields and notes keep
their original references. All cards made from the edited field see the change.

```text
history entry -> verify bytes -> publish a separate file -> update draft
                                                           |          |
                                                   Save changes    Discard
                                                           |          |
                                                    regular edit   no edit
```

A discarded draft can leave an unused file in collection media. Another
attempt can reuse it. Orbit checks the bytes again before reuse.
Recovery works with transfers paused. The saved note and media can reach
the next device independently when transfers resume.

### Why did cleanup keep a file marked unused?

A field can hold just the word `Earth`. The card template supplies the rest
of the filename when you study.

```text
template   <img src="map-{{text:Front}}.png">
field                        Earth
rendered   <img src="map-Earth.png">
```

[Cleanup](../packages/anki-core/native/src/sync/media_cleanup/templates.rs)
checks both reviewer faces and both browser previews, including in
local-only collections. It protects matching names even if no current
note uses them. For instance, the template above protects `map-Mars.png`
too. With `src="{{Front}}"` any file could be needed, so cleanup keeps
all candidates.

Custom scripts can select a different file each time you review.
Orbit [reads the HTML](../packages/anki-core/native/src/sync/media_cleanup/scripts.rs)
without running the code. When it finds a script tag, an inline event
handler, an embedded HTML document in `srcdoc` or a JavaScript URL,
cleanup keeps the entire set of possible files. This can keep extra files
even if the code never loads media. Anki's standard image occlusion setup
only draws the supplied image. Orbit recognizes that specific block and
still scans the rest of the template.

The [script tests](../apps/sync/test/media-script-cleanup.test.ts) show
why a preview can become stale. A new script may have arrived since
the check. A temporary offline edit can also hold cleanup until replay
removes the last copy of that script.

Even plain fields can become code when a template joins them.

```text
template       {{Front}}{{Back}}
Front          <scr
Back           ipt>play()</script>
browser sees   <script>play()</script>
```

An HTML parser usually discards an unfinished tag at the end of a field.
Orbit checks whether appending a letter, closing quotes and a closing
angle bracket would complete a start tag. If so, it keeps the files.
This can also hold cleanup for harmless unfinished markup. The template
scan checks replacements inside tag names, attribute names and navigation
URLs. A comparison like `2 < 3` still reads as plain text.

A filter such as `{{audio:Front}}` could turn “Earth” into
`[sound:voice.mp3]` on a device with an add-on. Orbit uses Anki’s tokenizer
to [inspect each filter](../packages/anki-core/native/src/sync/media_cleanup/filters.rs),
including filters inside conditional sections and browser previews.
An unknown filter holds cleanup for all files, even on a device without
the add-on. Ordinary formatting such as `{{text:Front}}` still allows
cleanup. This safeguard cannot rewrite filenames inside arbitrary
programs during package imports.

A paired collection also checks confirmed templates, queued edits and
recoverable conflicts. A late download may belong to a template that
exists only in one of those copies. Orbit checks again before moving
files to trash. The [integration tests](../apps/sync/test/media-template-cleanup.test.ts)
cover a stale selection, an intermediate offline edit and a competing
template after restart.

### Can the device that shared the collection recover its own files?

The first device already had the recording when it paired. Its journal
can know the recording's fingerprint without holding a second copy. A
deletion could otherwise produce a saved version with no playable audio.

```text
preview unused files     read only for the archive
confirm selection        verify or copy each tracked original
                                |
                         check file identities again
                                |
                         move selection to local trash
                                |
ordered deletion         make the saved version available by field
```

The [native archive](../packages/anki-core/native/src/media/archive.rs)
works offline. It uses the same verified copy when a peer replaces a
working file. If any copy fails during cleanup, the whole selection stays
in place. Copies already verified can be reused on retry. A local-only
profile still uses ordinary trash without creating a sync journal.

The [publisher test](../apps/sync/test/seed-cleanup.test.ts) deletes a
recording before the first media scan, then recovers it under a fresh
name while a newer recording occupies its old path. A file removed
outside Orbit before any local copy was saved may still be unavailable.

### What if the picture is the question?

Imagine the front says “Which planet is this?” and the picture hasn't arrived. Timing out and recording **Again** would count a memory failure even though you never saw the planet.

```text
Show the card immediately
  |
  +-- no local files referenced ----> ordinary review
  |
  +-- check this device's files ----> all present ----> timer may run
                     |
                     +-- missing ----> pause auto advance
                            |
                            +-- file arrives ----> check again
                            +-- bury ------------> next card, zero grades
                            +-- answer manually -> ordinary grade
```

The [shared hook](../packages/study-sync/src/use-review-media.ts) asks only about files the student has reached. A sound on the back should stay hidden until reveal. At that point a missing picture on the front still matters, even if the back only displays text. The student decides whether the picture is necessary. **Bury until tomorrow** removes this card from today's queue on the paired devices. The [browser test](../apps/sync/test/review-media-browser.test.ts) verifies that the other device receives the queue change without a new review.

### How can we tell if the copies agree?

Imagine a rename to “Plants” followed by a rename to “Botany”. A device
that skipped the first change can still show the correct final name.
That's why the [three-device test](../apps/sync/test/offline-scenario.test.ts)
checks intermediate results. A **prefix** means everything from the
beginning of the log through one particular position.

```text
position                    1                 2
continuous reader   seed -> Plants ---------> Botany
                              ^                 ^
fresh reader        seed -> Plants, reopen      |
fresh reader        seed -> apply both ------> Botany, reopen
```

We wait for the readers to reach the same position and finish local
uploads. Then we compare the shared data in a fixed order. A local undo
step or a thumbnail cache can legitimately differ. A card's due date,
a review ID and the alternative grade retained after a conflict must agree.

Each round also adds a note with a recording, then removes both from
another device. The note stores a file name, so checking its fields
alone would miss a damaged recording. We compare the file bytes too.
After deletion, we check that the card and note are gone and that their
deletion records, called **tombstones**, remain.

### What if both copies agree on the wrong due date?

Suppose a card has an 18-hour learning step and the study day ends in
12 hours. After an **Again** tap, Anki moves the card into the next
study day's queue. If Orbit put it in today's learning queue on both
devices, comparing the Mac and phone would still pass.

The [scheduler test](../apps/sync/test/scheduling.test.ts) gives a third
copy to [unmodified Anki](../apps/sync/test/scheduling/stock.py). It
receives the same original card, rating, tap time and reading duration.
It calculates the next interval itself.

```text
starting card          after Again              after Undo
    |                       |                       |
    +-- stock Anki ------> grade ----------------> undo
    +-- Orbit on Mac ----> grade ----------------> undo
    +-- Orbit on iOS ----> apply Mac grade ------> apply Mac undo
                            |                       |
                      compare all three       compare all three
```

The checks include the review history and the deck's daily counters.
Comparing only the last column would miss a phone that skipped both
changes. We also repeat the comparison with a tap made directly on iOS.
The one exception is a custom rule installed only on the Mac. The phone
should receive its 17-day interval and card data without running the rule.

## 7. What else can go wrong?

| Situation                                               | Where to follow the decision                                                                                                                      | Test                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Two different cards were graded in the same millisecond | [History row placement](../packages/anki-core/native/src/sync/review_time.rs)                                                                     | [Timestamp collisions and undo](../apps/sync/test/review-time.test.ts) |
| A review happened yesterday and arrives today           | [Daily progress](../packages/anki-core/native/patches/daily_progress.rs)                                                                          | [Late answers](../apps/sync/test/review-time.test.ts)                  |
| An offline device added a note to a deleted deck        | [Deck versions](../packages/sync-engine/src/authority/containers.rs) and [recovery](../packages/anki-core/native/src/sync/conflicts/additions.rs) | [Restoring a retained note](../apps/sync/test/deck-recovery.test.ts)   |
| A question arrives before its image                     | [Independent media queue](../packages/anki-core/native/src/media.rs)                                                                              | [Current card priority](../apps/sync/test/media-priority.test.ts)      |
| A device has never seen the collection                  | [Pairing and initial copy](../apps/sync/join.ts)                                                                                                  | [Mac and iOS exchange](../apps/sync/test/ios.test.ts)                  |

For the API, start with the [client examples](../packages/sync-client/README.md). For the full design, see [Orbit Sync](sync-engine.md).
