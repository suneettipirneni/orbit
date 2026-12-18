# Orbit Sync

**Milestone proposal for `next` · Mac, web, iPhone and iPad · baseline `cd3efc1`**

[Track functionality](sync-progress.md) with `pnpm sync:progress` and review [release readiness](sync-release.md) separately.

New to sync engines? [Follow one offline answer from the phone to the Mac](sync-walkthrough.md).
The walkthrough links each step to the code and its regression tests.

Design for one person studying on one device at a time. The ordinary switch
between devices needs no overlap between sessions. Each opens its own local
collection and requests changes since its last saved position.

```text
phone       study offline -> reconnect -> upload accepted -> close
relay                                         | saved at 42
Mac                                           +----> open later at 41
                                                     apply 42 -> next card
```

If the phone closes before uploading, the Mac can only show its last known
state. Keep the phone's changes queued across restarts. A person can answer
the same card twice even without running both apps at once. The relay still
needs to decide which grade counts and preserve the other for comparison.
[The handoff test](../apps/sync/test/study-handoff.test.ts) closes the first
replica after upload, makes the browser's first pull fail, then checks the
edited question and progress after returning to the window. It also verifies
the next grade on the original replica after the browser has closed.

The current experiment includes a [framework-independent TypeScript client and React bindings](../packages/sync-client/README.md)
and a [self-hosted Rust sync server](../apps/sync/README.md). An owner can now fork a schema-18
collection and its media into an encrypted seed at cursor zero. To shorten first sync, an
owner can publish a later confirmed collection while retaining the original media seed.
[Simulator coverage](../apps/mobile/modules/orbit-anki/tests/ConfirmedSnapshotTests.swift)
checks a fork, a later review and an offline grade across restart. The receiving device verifies
the private invitation, installs a separate copy, then follows independent collection and
[media logs](../apps/sync/README.md#attachment-sync). The native owner [snapshots available attachments](../packages/anki-core/native/src/media/snapshot.rs)
and records jobs in the note transaction. The [media worker](../packages/anki-core/native/src/media/handoff.rs)
verifies and encrypts the saved bytes independently. [Review prefetch](../apps/sync/test/media-priority.test.ts)
prioritizes note attachments for the current card and up to two upcoming cards.
[First open](../apps/sync/README.md#first-open-and-offline-media) now uses the same
priority list when downloading a large initial library. The receiver installs the
study database first, then resumes authenticated attachment chunks from disk.
The [reviewer](../packages/study-sync/src/use-review-media.ts) checks the visible
card's local files. A missing file pauses timed grades and offers a queue change
without a grade. [Browser](../apps/sync/test/review-media-browser.test.ts) and
[iOS](../apps/mobile/modules/orbit-anki/tests/ReviewMediaTests.swift) tests verify
that a peer receives the burial without gaining a review.
[Attachment tests](../apps/sync/test/attachment-jobs.test.ts) cover rollback, partial
batches, retry after a lost receipt, damage and replacements before the first scan.
External changes and files added after a save still depend on directory scans. [Device sessions](../apps/sync/README.md#manage-device-access)
follow [Linear’s session controls](https://linear.app/docs/security-and-access#sessions)
for listing sessions, revoking one or all others and expiring inactive sessions after
30 days. Orbit uses a separate owner credential, 24-hour single-use invitations
and explicit owner confirmation for returning offline devices. The server keeps
credential verifiers and never needs the private seed to make access decisions.
[Recovery tests](../apps/sync/test/sessions.test.ts) exercise competing claims,
revocation across restarts and replay of work saved during a long absence.
[Account-bound relays](../apps/sync/accounts/README.md) add a Better Auth session
check to each existing grant. One browser session can authorize several devices.
A [user-scoped registry](../apps/sync/accounts/registry.ts) associates each encrypted
collection with one account. The [relay](../apps/sync/src/access/account.rs) reads
the live approval on the host, so grading never needs to call an identity service.
[Account tests](../apps/sync/test/accounts.test.ts) cover sign-out, expiry, pairing,
cross-user isolation and delivery of changes saved while access was paused.

The [offline guide](../apps/sync/README.md#study-offline-and-catch-up) describes the current
review, progress and deck merge behavior. The library can [compare saved changes](../apps/sync/README.md#compare-saved-changes)
and queue a conditional restore of a simple review or note edit while offline.
Tests cover [review and content](../apps/sync/test/study.test.ts),
[offline note tags](../apps/sync/test/note-tags.test.ts),
[deck artwork, saved search conflicts and flag labels](../apps/sync/test/library.test.ts),
[offline scheduling preferences and atomic preset updates](../apps/sync/test/settings.test.ts),
[offline review and catch-up in the browser](../apps/sync/test/web-review.test.ts),
[duplicate submissions and failed preloads](../apps/sync/test/web-session.test.ts),
[live changes to an open review in Electron](../apps/sync/test/review-window.test.ts),
[stale turns and timers on iOS](../apps/mobile/modules/orbit-anki/tests/OrbitSyncTests.swift),
[review undo across incoming edits and offline races](../apps/sync/test/review-undo.test.ts),
[review deletion at interrupted replay boundaries](../apps/sync/test/review-deletion.test.ts),
[deletion of a deck open in Chrome](../apps/sync/test/deletion-browser.test.ts),
[session receipts across partial replay and restart](../apps/sync/test/review-receipts.test.ts),
[session credit after a local or remote restore](../apps/sync/test/restored-receipts.test.ts),
[live summary and undo in Chrome](../apps/sync/test/summary-browser.test.ts),
[linked offline review recovery](../apps/sync/test/review-branch.test.ts),
[server authority](../apps/sync/test/authority.test.ts),
[optimistic updates and reconciliation in React](../apps/sync/test/authority-browser.test.ts),
[compact review packets and replay against older grades](../apps/sync/test/compact-review.test.ts),
[fragmented grades, upgrades and interrupted deletions](../apps/sync/test/large-review.test.ts),
[resumable imports larger than one request](../apps/sync/test/fragments.test.ts),
[local edits and grades during import preparation](../apps/sync/test/preparation.test.ts),
[concurrent decisions](../apps/sync/test/conflicts.test.ts),
[offline comparison in React](../apps/sync/test/conflict-browser.test.ts),
[interrupted catch-up](../apps/sync/test/offline.test.ts),
[process termination inside the grade commit on both native bridges](../apps/sync/test/commit/restart.test.ts),
[abrupt termination with a pending grade](../apps/sync/test/crash-recovery.test.ts),
[compact acknowledgements and failed local writes](../apps/sync/test/delta.test.ts), [React rendering](../apps/sync/test/browser.test.ts)
and the [iOS simulator](../apps/sync/test/ios.test.ts). The remaining sections describe the
full milestone, including targets that have yet to be measured.

A student grades a card on the train, edits the next one, and quits in a tunnel. On reopening,
the grade, edit and next due card are already correct. Once the phone uploads, the Mac catches
up on its next connection. If the Mac was grading the same card, the student can see what happened to
both answers. Neither device has to wait for the other to keep studying.

**The contract is local completion.** A successful action means the device has durably saved
the change and the intent to replicate it. A server receipt means Orbit has stored it. A peer
checkpoint means that device has applied it. Keep those three facts separate in code and UI.

Orbit Sync will become the primary service. Existing desktop Anki sync stays an independent
option during migration. Retire hosted AnkiWeb in stages. Keep the local Anki scheduler, file
interchange and offline profiles. Start with one person's devices per collection. Shared editing,
presence and organization permissions are outside this milestone.

## What to borrow from Linear

Use Linear's documented behavior as the default at each design decision. Check the
latest primary sources before relying on an older description. When no public
evidence settles a choice, label the choice as Orbit's. Preserve the requirements
for encrypted content, independent hosting and durable offline review history.

[Linear's sync architecture](https://linear.app/now/scaling-the-linear-sync-engine)
separates instant local interaction from backend acceptance. [Jori Lallo's account](https://www.devtools.fm/episode/44)
describes last-update-wins behavior. Linear later introduced
[collaborative editing](https://linear.app/changelog/2023-12-06-editor-improvements)
for documents and issue descriptions. Orbit applies server order to simple
property assignments. The native owner gives each [scheduling preference](../packages/anki-core/native/src/sync/settings.rs)
an independent opaque version. Saving two preferences in one dialog creates two
assignments in a single local transaction. If the same save changes a preset or
reschedules cards, Orbit keeps it together as one conditional operation. Devices
validate the encrypted keys and values and rebuild their local queues. The server
can arbitrate the declared versions without reading the settings.
Rich-text fields still use safe field-level comparison.
The same-turn review policy and the rules for retaining review undo are specific to Orbit.
The scheduler keeps valid local steps as remote changes arrive. An undo enters the same
encrypted queue as a grade, so the server can reject it if another review has advanced
that card's version.

[Linear's issue update API](https://github.com/linear/linear/blob/master/packages/sdk/src/schema.graphql#L17704-L17776)
supports explicit label additions and removals. Orbit takes that approach to
[note tags](../packages/anki-core/native/src/sync/tags.rs). Anki saves a full
tag list, so the native owner compares the old and new memberships. The server
gets a keyed ID for each changed note and tag pair. This lets an offline
device remove one tag without undoing a different addition made on the Mac.

The tag catalog stores one spelling for each case-insensitive name. When a
user changes `Physics` to `PHYSICS` offline, the catalog and the affected
notes travel together. The device tracks all pending spellings under one
key so an early acknowledgement cannot undo a later rename on screen.
[Replay tests](../apps/sync/test/note-tags.test.ts) cover restarts, Unicode
names, rollback, undo and retry.

Upgrade the native collection engine on every paired device before using
case-only renames. Earlier builds require byte-identical catalog keys and
reject a rename at that position in the log. Updating the reader lets it
retry the same encrypted packet. The relay needs no schema change.

Orbit's conflict rule allows a pure batch of additions to replay on newer
versions. It preserves the first confirmed spelling for a duplicate membership.
Removals, spelling changes and transactions that also modify text or review
state stay conditional. If any predecessor is stale, the whole transaction
remains available in the encrypted conflict journal.

[Linear's custom views](https://linear.app/docs/custom-views) provide the model for
saving a query and evaluating it against current data. Orbit keeps saved searches
within the owner's paired collection. Anki stores saved searches, deck artwork and
flag labels in three dictionaries. Orbit's [library projection](../packages/anki-core/native/src/sync/library.rs)
replicates only the affected entries. It assigns a separate opaque version to each.
Cover changes and flag labels use server order. Saved searches use their names as
identifiers, so a rename checks both names in one operation. A stale edit cannot
silently recreate the old name or overwrite a new search at the destination.
The [comparison](../packages/anki-core/native/src/sync/conflicts/searches.rs) shows
the queries and any removals before a restore. Local dictionary reads still scale
with the size of that dictionary. One edited query in a 2,000-entry test sends a
single packet with a body under 1 KiB.

[Study sets](../packages/anki-core/native/src/sync/sets/) keep name, visibility and
membership in the collection transaction. These have independent opaque version
keys. Membership assignments use a single version per set and apply only explicit
card additions and removals. This keeps the server header bounded and lets a stale
edit rebase without replacing unrelated members. The [two-replica tests](../apps/sync/test/study-sets.test.ts)
cover interrupted delivery, lost receipts, name collisions, rollback and deleting
one reference from a set of 2,048. [The React test](../apps/sync/test/study-sets-browser.test.ts)
keeps search focus through a peer rename and restores a deleted set while offline.

[Linear's recently deleted issues](https://linear.app/docs/delete-archive-issues)
inspired a 30-day restore window. Orbit retains a deletion timestamp and the
membership rows so a late offline edit cannot implicitly resurrect a set.
Restoring changes only visibility. Expiration controls discovery and restore,
with no physical purge of the encrypted log or local membership rows.

The [study core](../packages/anki-core/native/src/study/review.rs) holds
the phone’s review token, timer and dependency watch together. Desktop
passes its own watch with each replay or conflict resolution. The [Rust core](../packages/anki-core/native/src/sync/review_watch.rs)
checks those dependencies while it holds the collection lock. If the question
changed, the core expires its token and reports the change to desktop
so it can retire its own ticket before another grade runs.
The [shared client](../packages/sync-client/src/relay/preparation.ts) combines
that decision with queue changes across the page. The reviewer keeps
the old face visible until the student continues. Only then does it read the latest
queue and start timing the next question. An offline grade already committed on
each device still goes through the server's competing review decision.

On Mac and web, the [local session owner](../apps/api/src/study/session.ts)
and [scheduler actions](../apps/api/src/study/actions.ts) are shared. Orbit's
browser workspace runs against the local Node process. It keeps the React sync
provider mounted during review and hides the library with Activity. The grade
response normally includes both faces of the next card. A failed preload
retries the read alone. Anki has one selected deck per collection, so the
latest explicit start owns the session across tabs. A same-origin broadcast
asks [other tabs](../apps/sync/test/tab-commits.test.ts) to reread local state
after deck and note edits, grades, undo or incoming changes. A clean
acknowledgment can also retire an upload without changing any card.
The receiving tab asks the shared owner for [fresh counters](../packages/sync-client/test/shared-progress.test.js)
so an open summary can clear its notice even when its own connection
is offline. This leaves the current card and network retry timer alone.
No card content or credentials cross that channel. This local ownership is separate from the
Rust server's authority over competing offline reviews.

The native owner collects [local changes](../packages/anki-core/native/src/sync/local_changes.rs)
in a temporary table in the same savepoint as the encrypted outbox. The owner
drains it after each command, including commands without an undo step. Up to
64 keys identify affected records. Large edits request a full refresh. Only
the refresh scope leaves the worker. A note that affects the current turn
retires the scheduler ticket before another command can grade it. The web API
binds the hint to the request that made the edit. The receiving tab rereads
the queue only if the change can affect review.

[Card statistics](../apps/sync/test/local-changes.test.ts) compute missing
last-review times from the log on linked replicas. Anki normally caches that
value in the schedule during the read. A later edit could otherwise capture
that cache write and compete with a genuine grade on a different device.

[Opening preset settings](../apps/sync/test/writer-queue.test.ts) also reads
the hour when the next study day begins. Anki normally saves 4 AM if the
collection has no value yet. On a paired device, simply opening settings
could then compete with a deliberate change from another device. The
[scheduler adapter](../packages/anki-core/native/prepare-scheduler-reads.ts)
uses the same default in memory. Explicit saves still sync, including a
change back to 4 AM. Unpaired profiles keep Anki's original behavior.

[Upgraded replicas](../apps/sync/test/review-cache.test.ts) may already have this
local timestamp. During replay of a server-accepted grade, Orbit treats a missing
timestamp and a cached one as equivalent only if confirmed history reproduces
the cached value and the rest of the schedule matches. Pending local grades
cannot supply that proof. For a competing branch, Orbit checks the history
before the winning grade and requires each later step to match its predecessor
exactly. The check leaves sealed proposals, server versions and existing
conflicts intact.

Orbit also applies Linear's [restart and retry behavior](https://linear.app/docs/get-the-app)
to attachments. The local file layout and recovery rules are Orbit-specific.
Anki's collection connection owns the note savepoint. Its jobs identify immutable
ranges in a staging file, including the hash expected for each one. The background
worker acknowledges those jobs only after committing the corresponding encrypted
packets or identifying a duplicate. The latest working copy is checked independently
so a later edit can follow a saved file. The collection and media cursors can advance
at different rates.

| Evidence                                                                                                                                                                                                                                                               | Decision for Orbit                                                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linear [serves interactions from a local database and catches up from a checkpoint](https://linear.app/now/rebuilding-delta-sync-read-path).                                                                                                                           | Keep the complete study database on disk. Replicate ordered domain changes. An idle reconnect costs one checkpoint check.                                                             |
| [Tuomas Artman's architecture talk](https://linear.app/now/scaling-the-linear-sync-engine) and [Yuya Fujimoto's illustrated notes](https://www.fujimon.com/blog/linear-sync-engine) describe a reactive in-memory model, persisted transaction queue and live updates. | Give React synchronous access to the active working set. Keep the durable queue in the native owner. A component should never orchestrate upload, retry or reconciliation.            |
| Linear [optimized repeat launches](https://linear.app/changelog/2021-03-31-startup-performance-improvements) by changing what loads eagerly and preloading likely needs.                                                                                               | Start library and active review reads immediately. Prefetch visible rows, the next face and its media. Leave cold history, charts and offscreen details on disk.                      |
| Linear [retries after restart and surfaces prolonged backlog](https://linear.app/docs/get-the-app). It also documents risks from overlapping offline edits.                                                                                                            | Make offline study a supported mode. Preserve competing values, especially grades. Keep routine transfers invisible.                                                                  |
| Linear [compared new and old delta results in shadow traffic](https://linear.app/now/rebuilding-delta-sync-read-path).                                                                                                                                                 | Compare replay against native collections before enabling writes on real profiles. Begin with a per-collection ordered index. Add a separate serving index only if traces warrant it. |

These are design lessons. All numbers below are proposed Orbit release gates. We have no
comparative measurements of Linear.

## What the user feels

- **Open, browse, search, edit, review, undo, quit.** Use local data even during a connection
  timeout, authentication expiry, backlog drain or service outage. No launch handshake, global
  sync lock, disabled workspace, per-save spinner or network wait on exit.
- **Answer a card.** A press immediately claims that turn and paints feedback. Prepare the
  next face in parallel. Only reveal the next actionable turn after the local scheduler commits
  and validates it. On local failure restore the answer and focus, explain the error and allow
  retry. A lost upload acknowledgement never rewinds a review.
  Mac and web [prepare both faces](../apps/api/src/study/actions.ts) after the grade.
  A remote edit to another note updates the library without fetching the
  study queue again. The [native owner](../packages/anki-core/native/patches/review_undo.rs)
  checks each committed batch for scheduling changes and expired undo steps.
  The host checks the current turn's dependencies at the same point, since a
  student can advance during a long download. If either check requires a new
  read, reuse prepared faces only when the scheduler reissues the same turn
  and card ID. An edit to that card can leave its ID unchanged.
  The [React queue](../apps/web/src/components/study-review/use-study-queue.ts) groups
  notifications during presentation into one follow-up read. The 120 ms rating
  feedback window is an Orbit interaction choice. Reduced motion skips it.
- **Receive a change.** Patch visible rows in place. Retain scroll, selection, keyboard focus
  and unsaved text. Keep a revealed card visually stable. If its content or schedule changed,
  invalidate its turn, reject stale grades and offer the updated card.
- **Stay offline.** A local write updates the pending count without restarting
  a failed network request. The [session loop](../packages/sync-client/src/session/channel.ts)
  retries with jitter. Browser connectivity, app resume and manual retry can
  shorten that wait. Only explicit retry can resume a denied session.
- **Know when attention matters.** Show last successful sync, pending changes, media readiness
  and device progress on demand. Following [Linear's backlog indicator](https://linear.app/docs/get-the-app),
  the shared [client notice](../packages/sync-client/src/session/pending-notice.ts) stays quiet
  for ordinary saves. Orbit's thresholds are ten operations or ten seconds with
  unsent work. The [session summary](sync-walkthrough.md#can-i-switch-devices-when-i-finish-a-session)
  shows pending work as soon as the local count is known because the student
  may be about to switch devices. The [React hook](../packages/sync-client/src/react/use-sync-status.ts)
  subscribes only to the resulting message. A [browser test](../apps/sync/test/pending-browser.test.ts)
  holds the first upload open through a deck creation and a grade, then checks
  the count, focus and peer data on reconnect. Surface conflicts, storage
  exhaustion and sign-in recovery with a specific
  action. Announce meaningful state changes once to assistive technology.
- **First pairing and uncached attachments** can require network access. Give a new device
  resumable setup with real progress. Keep the original usable. Prioritize due media, reserve
  layout space, and allow deferring a card with missing required audio or imagery without
  grading it. Show when a deck is fully available offline.

### Budgets to test

[Mac measurements and reproduction commands](sync-measurements.md) cover the web reviewer, offline capture, media staging and a 10,000-review reconnect.

Measure release builds on a reference Apple silicon Mac and physical iPhone and iPad. Record
device, OS, refresh rate and power mode. Establish today's local-only baseline first.

| Measurement                                                              | Initial target on each device                                                         |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| Key or tap to visible feedback, including while catching up              | p95 within one display frame, p99 ≤ 50 ms                                             |
| Single grade or ordinary note save to durable local receipt              | p95 ≤ 30 ms, p99 ≤ 75 ms                                                              |
| Grade to next usable, prewarmed text card, excluding intentional motion  | p95 ≤ 80 ms. Also report actual end-to-end time with motion                           |
| Warm navigation to populated library or first browser page               | p95 ≤ 100 ms. Measure search, usable Statistics and cold launch separately            |
| Added p95 latency vs the same run with replication disabled              | ≤ 5 ms per interaction. No sync-attributed UI task over 50 ms                         |
| Commit to visible peer update, two active clients, 50 ms RTT, no backlog | p95 ≤ 500 ms for small changes, p99 ≤ 2 s                                             |
| Reconnect with 10,000 small changes at 50 ms RTT and 20 Mbps             | first applicable page within 1 s, drained within 15 s while grading remains in budget |

Extend [the desktop fixture](../apps/desktop/test/responsiveness.ts) with 500 decks,
100,000 cards, a million reviews, large rich notes and mixed media. Use identical seeded
profiles on both platforms. Run ≥ 1,000 interactions per hot path per condition across multiple
launches. Compare disabled, healthy, 2 s RTT with packet loss, never-resolving requests,
airplane mode and a reconnect storm. Track input → paint → local commit → next usable view
separately from enqueue → receipt → peer apply. Count missed frames, query executions,
component commits, peak RSS, backlog bytes, battery and disk growth. A placeholder never
counts as usable data. Validate peer timing with synchronized test clocks or bound the error.

## Where the work belongs

```text
React DOM / React Native    ← immutable query snapshots and local receipts
           ↓ typed commands                     ↑ changed keys and versions
Mac collection owner / iOS Collection actor     │
           ↓                                    │
Shared Rust adapter → local SQLite transaction ──┘
                      collection + versions + outbox + applied cursor
                              ↕ short pages through owner
                 background transport and media workers
                              ↕ push / pull / wake
                 Orbit service → ordered log + snapshots + blobs
```

- [Desktop owner](../packages/collection/src/native/owner.ts) and [iOS actor](../apps/mobile/modules/orbit-anki/ios/Collection.swift)
  remain the only writers. The [desktop worker](../packages/collection/src/native/worker.ts)
  rejects commands while Anki sync is busy. Preserve that guard for the legacy provider.
  Orbit transport runs independently and never occupies the command queue across a network wait.
- [Shared Rust replication](../packages/anki-core/native/src/sync.rs) handles change
  capture, encryption and replay through [Node-API](../packages/anki-core/native/src/lib.rs)
  and the [iOS bridge](../packages/anki-core/native/src/ios.rs).
- [The TypeScript client](../packages/sync-client/README.md) owns query identity,
  preloading, subscriptions and command receipts. Each renderer has its own cache.
  [The primary desktop window](../apps/web/src/components/sync/workspace-sync.ts)
  drives the session for the other windows.
- [The self-hosted Rust relay](../apps/sync/README.md) orders changes and checks
  versions in SQLite. A phone can connect directly while the Mac is asleep.
  An idle client [leaves a request open](../apps/sync/src/http.rs) for up to ten
  seconds. A new commit can wake that request immediately. The timeout lets an
  idle client renew its request without setting a ten-second delay on updates.

### How much does a React screen need to know?

A screen needs a local query or a command and the shared React bindings.
It can subscribe to a library, submit a grade or show pending work without
choosing a URL, decoding a packet or deciding when to reconnect. For
example, [the phone's deck editor](../apps/mobile/app/deck-name.tsx)
saves through [the shared client](../apps/mobile/src/use-collection-write.ts).
[Review](../apps/mobile/app/review.tsx) uses `useMutation` to grade a card.
For a paired profile the database saves the grade and outgoing operation together,
so quitting the app after a save cannot separate them.

```text
         React DOM                       React Native
              +---------------+---------------+
                              |
                   @orbit/sync-client/react
                 useLiveQuery / useMutation
                              |
                   @orbit/sync-client
                 cache, commands, retries
                              |
                   createProfileAdapter
              +---------------+---------------+
              |                               |
       local workspace API              Expo native module
       Node collection owner            iOS Collection actor
              |                               |
              +---------------+---------------+
                              |
                     shared Rust code
             scheduler, SQLite, encryption, replay
```

[The provider](../packages/sync-client/src/react/sync-provider.ts) attaches the adapter
while the profile is mounted. [The shared adapter](../packages/sync-client/src/profile/adapter.ts)
checks the owner's replies for both channels. The host provides a local status
read and one exchange per channel. [The TypeScript session](../packages/sync-client/src/session/channel.ts) schedules
the next exchange, remembers local edits during a request, applies retry delays and
publishes changes. This works for an imperative client without React too.

Consider a rename on the Mac while the phone is showing the library.
After Rust has saved the edit, the client invalidates affected queries.
For example, [the library](../apps/mobile/src/use-library.ts) reads the new
deck name from local storage and publishes a new snapshot. Library, deck
detail and statistics share this read on iOS. A deck's due count and the
day's progress arrive together even when another page commits mid-read.
[`useLiveQuery`](../packages/sync-client/src/react/use-live-query.ts) subscribes
with `useSyncExternalStore`. It can suspend for the first local read.
During a refresh, the existing deck list stays visible. A paused or
offline device catches up when its connection resumes.

The Mac, browser workspace and iOS app share the [TypeScript relay adapter](../packages/sync-client/src/relay/exchange.ts).
On iOS the [Expo entry](../packages/sync-client/src/expo/index.ts) reads sealed
outbox packets from the local module and returns small ordered batches for replay.
[Swift](../apps/mobile/modules/orbit-anki/ios/ExpoRelay.swift) checks the destination,
authenticates each request and keeps the collection and media actors available
during network waits. Rust commits the changes and their position together.
Before combining parallel responses the client [compares checkpoints](../packages/sync-client/src/relay/checkpoints.ts)
at every shared position. A disagreement pauses replay with the queue intact.

[Snapshot installation](../packages/sync-client/src/expo/snapshot.ts) uses the
same client to verify the staged receipt without applying the response. During
recovery, Rust selects the next unresolved upload. The client disables read-ahead
and checks every commit before Swift can publish the staged directory. The
[Swift integration tests](../apps/sync/test/swift-client.ts) run this client in Node.

### The first engineering risk is atomic capture

The [desktop reviewer](../packages/anki-renderer/src/node/study/index.ts) and
[study core](../packages/anki-core/native/src/study/review.rs) use `OrbitAnswerCard`
for paired collections and `AnswerCard` for local ones. Both reach the same scheduler.
In the [pinned core](../packages/anki-core/native/build.ts) at 26.09.4,
`rslib/src/scheduler/answering/mod.rs` writes much more than a rating. A turn can change the
revlog, deck statistics, siblings, leech tags and custom scheduling state. An event emitted
after the RPC returns leaves a crash window. Time Machine is partial, expires and lives
outside the collection. Neither its events nor the owner's per-open ID and `total_changes()`
can serve as the replication log.

1. The [version-checked patch](../packages/anki-core/native/prepare-orbit-sync.ts)
   extends `Collection::transact_inner` before
   `commit_rust_trx`. Capture touched keys and typed before/after effects on the same SQLite
   connection. The pin uses [savepoints](https://www.sqlite.org/lang_transaction.html).
   The [crash tests](sync-walkthrough.md#what-if-the-app-dies-while-saving-the-grade)
   exercise the outermost commit on both bridges. Also verify nested rollback, cache
   invalidation and native undo behavior.
   Use namespaced tables in Orbit-enabled profiles. Strip private metadata from portable
   exports. Test backup, DB check, schema upgrade and reopening with stock Anki.
2. Assign a durable command ID before submission. Within the same transaction validate the
   expected version, run the native operation, record its receipt, advance the local revision
   and append the immutable outbox entry. Repeating the ID returns the recorded result.
   Publish changed keys after commit. A failed journal write fails the whole operation.
   Tag transactions as local, remote or maintenance. Applying remote effects must never
   enqueue a second copy. Keep replication bookkeeping out of native undo and UI revisions.
   After an IPC disconnect look up the result by ID before retrying a grade, note edit or deck rename.
3. Inventory every writer, including direct SQL, imports, undo/redo, maintenance, schema
   changes and media. The [writer inventory](../apps/sync/test/writers/README.md)
   maps native entry points to test coverage. An [independent snapshot](../apps/sync/test/writers/snapshot.ts)
   compares committed rows against captured keys and both copies after replay.
   The [SQL bridge](../packages/anki-core/native/patches/dbproxy.rs) enters the same
   savepoint as ordinary Anki writes. [Schema conversion](../packages/anki-core/native/prepare-replica-schema.ts)
   checks the file before opening an older database or closing to an older format. [Study sets](../packages/collection/src/native/study-set-storage.ts)
   use the collection transaction for paired profiles and the original sidecar
   for unpaired profiles. Keep Time Machine local.
   [Media repair](../apps/sync/test/writer-media.test.ts) can rewrite a note to
   point at a new filename. SQLite can roll back the note but cannot recover a
   deleted file. Keep the original until the note, image job and outbox entry commit.
   If two images normalize to the same name, a retry needs the original bytes
   to choose the correct suffix. [Cleanup](../packages/anki-core/native/patches/media_repair.rs)
   skips changed files, aliases and uncommitted outer transactions.
4. If the hook misses writes, prototype connection-local change tracking inside the pinned
   core with explicit operation context. Block enrollment for uncovered paths. Never fall
   back to a best-effort second write. Keep the prototype on disposable profiles until
   power-loss tests and round-trip comparisons pass.

## Replication protocol

[Protocol 6](../apps/sync/README.md#upgrade-a-linked-collection) lets the
relay enforce a minimum reader version without inspecting encrypted data.
The first new entry submitted under protocol 6 and the version change commit
together. The server rechecks compatibility inside the write transaction,
including requests that were already waiting when another device upgraded.
Orbit chose a collection-wide boundary because the server cannot know which
sealed operation first needs a newer reader. A [browser test](../apps/sync/test/update-browser.test.ts)
covers a grade and reload while the server is outdated, then recovery on retry.

A [new study day](../packages/anki-core/native/src/sync/rollover.rs) can
restore a buried card while both devices are offline. The server checks the
schedule version for each card separately. A timer cannot overwrite a later
grade and a second timer cannot invalidate the first grade of the day.

```text
ordered operation       schedule version    visible result
bury card                     P             buried
Mac restores P                P             available
phone restores P              P             available
phone grades P                G             one review
tablet restores P             G             obsolete timer ignored
```

The [replica tests](../apps/sync/test/writer-queue.test.ts) cover restart,
a failed second restore and suspension in either order. The [iOS test](../apps/mobile/modules/orbit-anki/tests/RolloverTests.swift)
starts at the library read. [Packet verification](../apps/sync/test/rollover-format.test.ts)
rejects changes to other schedule columns under this marker. A rejected timer
leaves no choice for a person to resolve. Two competing grades still do.

The [history checkpoint](sync-walkthrough.md#5-what-if-the-server-lost-a-change-while-i-was-away)
adds an ordered fingerprint to a position. A restored server may have the same
number of entries as the phone and still have different history. Both sides
compute the fingerprint from the IDs they store. A mismatch pauses the
affected stream before the server accepts dependent uploads. This is an Orbit
extension for self-hosted backups. Collection and media each have a separate
fingerprint. A [media preview](../packages/anki-core/native/src/media/preview.rs)
stores the observed server head separately from the last applied chunk.
The [restore tests](../apps/sync/test/media-checkpoint.test.ts) cover a restart
while the preview is visible and older files are still arriving.

Use a complete local replica of structured data. Keep only the working set in JS memory.
The server sequences changes and owns the accepted version of each opaque resource.
The [implemented protocol](../apps/sync/README.md#who-decides-what) records the
verdict and immutable log entry together. Devices authenticate the payload,
materialize that verdict and preserve remaining local edits. The target protocol
below adds device membership, epochs and finer-grained coverage.
Use domain operations with typed effects so replay never needs to execute another device's
template, JavaScript, wall clock or random scheduler choice.

### Identity and ordering

| Identifier                           | Meaning                                                                                                                                                                             |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `collectionId, epoch`                | Persistent Orbit collection and generation. Destructive replacement starts a separately confirmed generation.                                                                       |
| `deviceId, localSeq, opId`           | Registered installation, monotonic per-generation sequence and unique operation ID. A restored clone receives a fresh installation identity.                                        |
| `entityId, baseVersion`              | Stable Orbit ID mapped to a local Anki ID, plus the observed predecessor per affected field or schedule. Use operation IDs as versions so offline writes can depend on one another. |
| `cursor`                             | Last contiguous server sequence committed on this device. Distinct from the local query revision and the largest upload receipt.                                                    |
| `schema, reducerVersion, keyVersion` | Versioned payload, merge rules and encryption key. Unknown required versions pause replication at the last good cursor.                                                             |

Seed the ID map once, include it in snapshots and allocate fresh IDs for concurrent creation.
Represent native 64-bit IDs losslessly across JS boundaries. Preserve Anki GUIDs for export.
GUID plus ordinal can suggest matches during migration. Require review for ambiguity, duplicate
imports and changed templates. Never equate two local row IDs across installations.

### Steady state

1. **Push.** Read committed entries in device order. Start the first small batch promptly,
   coalesce bursts for up to 20 ms and negotiate [page limits](../apps/sync/README.md#protocol-and-limits).
   The current protocol starts with 64 outgoing operations and permits up to 256 after
   negotiation. A compact receipt reuses only bytes from the corresponding upload.
   [Linear retries locally stored changes as connectivity returns](https://linear.app/docs/get-the-app#real-time-sync-and-offline).
   Orbit uses one [in-memory upload position](../packages/sync-client/src/relay/upload-window.ts)
   per replica so another grade can reach the server during catch-up. The
   [native outbox](../packages/anki-core/native/src/sync/outbox.rs) locates the
   next unsent batch by the last stored ID. It retains every row until ordered
   replay. The [shared pipeline](../packages/sync-client/src/relay/pipeline.ts) allows one such upload alongside a buffered read.
   A failed request retries from durable state. See the [multi-device tests](../apps/sync/test/live-writes.test.ts).
   Seal payloads off the owner thread and persist the exact wire bytes before sending.
   `POST /collections/{id}/changes` checks authorization, epoch, protocol, sizes and origin
   sequence. In one transaction lock the collection head, append new entries with contiguous
   sequence numbers and persist receipts. A retry returns the same mapping. Reject ID reuse
   with different bytes or gaps. Emit a wake only after commit.
2. **Pull.** `GET /collections/{id}/changes?after=C&through=H` returns ordered pages through
   a fixed head, with a continuation. Subscribe before sampling the head, recheck after draining
   and periodically reconcile even with a live socket. Dropped, repeated or reordered wakes are
   harmless. A receipt for 104 while at 100 still requires fetching 101–104, including the echo.
3. **Reconcile.** Keep the last confirmed values for keys touched by pending local writes.
   For each incoming group reconstruct those keys at the confirmed prefix, fold server actions
   in order, absorb matching local echoes, then reapply remaining intents in dependency order.
   Persist confirmed versions, resulting native state, conflicts, outbox retirement and cursor
   together. Publish one coherent changed-key set. A matching echo with unchanged projection
   costs zero content renders. Upload success alone cannot discard the pending overlay.
   After commit, report the applied cursor separately so peers can distinguish delivery from
   upload. A device with unresolved conflicts reports those alongside its cursor.
4. **Stay responsive.** Decode and validate outside the writer. Target ≤ 4 ms owner slices,
   yield between atomic groups, prioritize local turns, and shrink batches under contention.
   Bound in-flight bytes and slow pulls when apply falls behind. Orbit's [small-change
   transaction](../packages/anki-core/native/src/sync/group.rs) stops after 16 operations
   or about 2 ms of processing. Each operation retains its own verdict, cursor and savepoint.
   When an entry fails, publish the durable prefix and resume at the failed entry.
   The [reconnect benchmark](../apps/sync/README.md#reconnect-benchmark) measures the
   original backlog separately from grades made while it drains. Linear describes
   [ordered streaming and limiting payload work](https://linear.app/now/rebuilding-delta-sync-read-path).
   Orbit uses bounded pages and keeps the same sealed bytes in each local journal.
   For an [ordinary grade or undo](../apps/sync/test/review-format.test.ts),
   Orbit packs the signed integers and deck blobs before encryption. Each operation
   remains self-contained. No packet needs the previous packet to decode, and
   the server can still decide each grade in sequence. This encoding is specific
   to Orbit. [Reconnect measurements](sync-measurements.md#packed-reviews)
   compare it with the earlier JSON format.
   The [server read path](../packages/sync-engine/src/log/page.rs) uses the stored byte
   lengths for new echoes and reads through the transaction's exact head.
   The [shared adapter](../packages/sync-client/src/relay/read-ahead.ts)
   can buffer one additional page while applying the current one. Orbit chose
   this bound to limit buffering. After an entire batch of at least 64 local
   packets comes back in order through the server head, the next request can
   carry the following durable batch. Each upload waits for server ordering
   of its predecessor. An intervening grade stays behind both batches.
   The next step verifies the durable cursor, fingerprint and exact packet prefix before
   consuming the response. A partial commit or restart drops the buffer and
   [retries from disk](../apps/sync/test/upload-ahead.test.ts).
   The request offset may be ahead of the durable cursor. Never use a read offset as a delivery acknowledgement
   or a retention floor.
   The [Rust server](../packages/sync-engine/src/encoding.rs), [TypeScript adapter](../packages/sync-client/src/relay/packet-encoding.ts)
   and [shared packet codec](../packages/sync-client/src/relay/binary-codec.ts)
   negotiate Base64 for the HTTP copy to reduce transfer size. Local receipts still
   compare against the original bytes, including retries across a downgrade.
   The current core
   [stages ciphertext incrementally](../apps/sync/README.md#large-deck-imports). Orbit uses
   [a per-collection decoder](../packages/anki-core/native/src/sync/preparation.rs) for oversized
   operations and [temporary SQLite tables](../packages/anki-core/native/src/sync/bulk.rs)
   for accepted inserts. The owner yields between staging calls with a 2 ms work target.
   React sees one change event after the final transaction. That transaction can still exceed
   the slice target. The longer-term goal is to stage oversized imports or
   schema migrations in a shadow copy, replay intervening local edits, validate the head and
   swap at a safe boundary. If rebase fails, leave the live copy intact.
5. **Recover.** Retry transient failures with capped exponential backoff, jitter and server
   retry hints. The client pauses on revoked access, incompatible protocol, a history
   mismatch or an [unverifiable encrypted operation](sync-walkthrough.md#what-if-the-ids-match-but-my-phone-cant-read-an-edit).
   An unreadable operation leaves earlier commits visible and the local queue intact.
   This check runs after page validation. For attachments, an unreadable
   [ordered packet](../packages/anki-core/native/src/media/receive.rs) pauses
   only the media stream. Failed preview reads and initial downloads remain
   separate from ordered replay. A full server
   [pauses the affected stream](../apps/sync/README.md#limit-database-growth)
   until explicit retry or restart. Whole-directory quotas and general schema
   recovery still need separate handling.
   Preserve local work and offer repair or export. On iOS persist progress before suspension,
   resume on foreground and treat [background execution](https://developer.apple.com/documentation/backgroundtasks/choosing-background-strategies-for-your-app)
   as an optimization. Flush local transactions on quit. Upload can resume next launch.

### Conflicts that matter to students

| Concurrent changes                         | Proposed deterministic rule                                                                                                                                                                                                                                            |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Different note fields or independent flags | Merge at field granularity. Preserve stable field IDs through rename and reorder.                                                                                                                                                                                      |
| Same rich-text field                       | Coalesce equal values. Keep the first sequenced value visible and retain both versions and their common base in a synced conflict. Resolution is a new conditional edit. Never splice HTML automatically.                                                              |
| Tags or set membership                     | Use observed-remove semantics. Removing a known addition leaves an unseen concurrent addition intact.                                                                                                                                                                  |
| Deck moves, renames or schema changes      | Apply against the expected parent/schema. Reject cycles, collisions and incompatible conversions into a recoverable conflict. Keep dependent edits together.                                                                                                           |
| Delete versus edit                         | Tombstone wins visibility. Retain the competing edit for explicit recovery. A late edit cannot recreate the entity.                                                                                                                                                    |
| Two answers to one scheduled turn          | Accept the first sequenced valid successor of the schedule version. Keep both attempts and their provenance. Only the accepted branch contributes to the active schedule, revlog, FSRS inputs and counts. Show the alternate in review history with a recovery action. |
| Undo or redo                               | Append a compensating operation referencing the original and its affected versions. Apply only to still-valid effects. Invalidate stale undo tickets after remote overlap. Never rewind the whole database.                                                            |

**Field identity.** A text position has meaning only under one field
layout. The server can order two different field edits independently, but
a layout change must account for every accepted field edit on that note
type. The [layout rules](../packages/anki-core/native/src/sync/versions/layouts.rs)
derive one keyed label per type. A font or pin change alone does not
advance its layout. Moving a note between types claims every field position
even when the mapping keeps identical text. This is deliberately conservative.
An unseen change to a different note of the same type can require a fresh
layout change.

```text
Start with Front = x and Back = x. The string is unchanged by a swap.

                 first decision             second decision
swap first       new order Back, Front      old answer kept for comparison
edit first       old order Front, Back      swap kept as a conflict
```

An ordinary edit cites the layout generation. The relay folds the operation
ID into a running digest of accepted edits. Replacing the layout checks
that digest, then advances the generation. A rejected swap cannot become
the parent of an accepted edit. These two clocks use the same [server
transaction](../packages/sync-engine/src/authority/containers.rs) as deck membership.
Version 5 identifies their combined header. A reader reconstructs both sets
of guards after decryption.

A [persistent hold](../packages/anki-core/native/src/sync/reconcile/layouts.rs)
keeps the visible labels, notes and newly added cards together if replay
stops between the peer change and a local echo. A new offline edit still
names the visible generation. The final echo releases the held rows and
installs the winning names atomically. [Restart and arrival-order tests](../apps/sync/test/field-layout.test.ts)
check this boundary. [Conversion tests](../apps/sync/test/field-conversion.test.ts)
also verify the original label in the comparison. An encrypted single-note
edit carries its field names and optional Anki IDs. A unique surviving ID
can identify the current value across positions. If the layout changed,
the old row stays available for inspection without an automatic overwrite.

**Deletion previews.** A confirmation dialog may stay open
while the collection catches up. If a phone grade arrives in that window,
a deletion submitted now would already cite the new schedule version.
The relay cannot tell which version the person saw. The [shared Rust preview](../packages/anki-core/native/src/sync/deletion.rs)
checks affected notes and sibling schedules again before deleting. It runs
locally for desktop and web deck deletion and for iOS deck and note deletion.
The [React Native hook](../apps/mobile/src/use-deletion.ts) displays the counts.
The [core editor](../packages/anki-core/native/src/study/editor.rs)
checks the revision and deletes in one uninterrupted turn. A [simulator test](../apps/mobile/modules/orbit-anki/tests/DeletionTests.swift)
keeps both previews open across an incoming grade.
When the grade is still offline, the relay orders the competing operations.
[Tests](../apps/sync/test/writer-deletion.test.ts) cover both arrival orders,
a grade outside the branch and undo while a filtered deck borrows a card.

**Scheduling presets.** Changing a preset can rewrite several cards and
add a history row for each. A reschedule entry records an interval change.
It must never count as another answer. [The row audit](../apps/sync/test/writer-preset.test.ts)
compares the original grades before and after rescheduling, undo and redo.
If an offline grade and a reschedule claim the same card, the relay orders
one winner. A losing batch cannot change the other cards in the batch.

A preset rename needs its own version even if it leaves all schedules
unchanged. [Protocol 6](../packages/anki-core/native/src/sync/versions/presets.rs)
also versions the assignment of each deck and tracks use of custom presets.
Two decks can adopt one preset while offline. Removing that preset requires
observing both assignments. The membership check uses the same mechanism
as a deck deletion.

```text
Mac    remove P, move known decks to Default
phone  assign another deck D to P while offline

relay order              confirmed result
remove, then assign      P removed, D keeps its old preset
assign, then remove      D uses P, removal retained for comparison
```

[Restart tests](../apps/sync/test/preset-membership.test.ts) stop between
decisions. The app keeps a pending assignment usable until the second
decision arrives. A returning older client may have queued an assignment
before these checks existed. The [reader](../packages/anki-core/native/src/sync/reconcile/presets.rs)
checks the final references against confirmed rows, including local rows
hidden by pending edits. Only a removal needs to inspect all the decks.

**Deck lifetime.** A deletion describes the exact cards that the user reviewed
for removal. A new card on another device was never part of that choice. The
[server](../packages/sync-engine/src/authority/containers.rs) checks an opaque generation
on entry and a rolling version on removal. A concurrent admission changes the
version even when the deleting device subsequently uploads its own admission.
Renames leave the generation intact. An undo that recreates a removed deck
starts a fresh generation. A filtered card depends on its original and temporary
decks. These checks apply once per destination per operation.
[Three-device tests](../apps/sync/test/deck-lifetime.test.ts) exercise both
arrival orders, fragmented content and restart between decisions.

The [local deck and preset overlay](../packages/anki-core/native/src/sync/container_overlay.rs)
keeps the deck visible for provisional cards while waiting for an ordered
rejection. If a note addition loses the race, [comparison and recovery](../apps/sync/test/deck-recovery.test.ts)
can restore a retained note or [an entire import of new notes](../apps/sync/test/import-recovery.test.ts)
to the default deck in one conditional operation. The destination name is
part of the comparison. The preview samples at most three notes from a batch.
Local validation checks every note, card and template again on restore.
Peers stage large inserts before committing them with the decision. An
offline decision remains provisional until the server orders it.

Two devices can assign different row IDs to the same imported note. For
new writes, creating, releasing or changing a nonempty GUID claims a
[collection-specific opaque key](../packages/anki-core/native/src/sync/versions/resources.rs)
for each affected GUID. A competing creation can therefore invalidate a
whole pending restore. Ordinary field edits remain independent. The server
can correlate uses of a key within the collection. It cannot inspect the
GUID or validate the content. An [encrypted marker](../apps/sync/test/note-identity.test.ts)
preserves the original write sets when replaying earlier history. Upgrade
all writers together. Existing duplicates still need migration review.

**Worked example.** Both devices start from card version `v7`. Offline, the phone grades
Again (`P1`) and later Good (`P2` based on `P1`). The Mac grades Easy (`M1` based on `v7`)
and uploads first. The ordered log becomes `M1, P1, P2`. Both devices settle on the exact
`M1` schedule. Preserve the complete phone branch as a linked alternative. Reverse its
provisional statistics and sibling effects without touching unrelated reviews. Let the student
inspect both branches, keep the current one or select a still-applicable alternative through a
new conditional operation. If later reviews depend on the winner, offer comparison and export
instead of silently rewriting them. This first-valid-branch policy needs product testing.

The [native comparison](../packages/anki-core/native/src/sync/conflicts/branches.rs)
now groups up to 64 simple grades by authenticated schedule predecessor and exact
card continuity. It rebuilds these links locally when upgrading an older replica.
Only unresolved steps participate. The [restore](../packages/anki-core/native/src/sync/conflicts/restore.rs)
checks the current winning version and its saved receipt, removes the winner's
contribution and adds each retained attempt's own study-day delta. A different
card studied in between the attempts keeps its contribution. The existing server
protocol checks every decision ID and the schedule in one conditional write.
The index stays local and is removed from portable exports. Complex side effects
and later dependent answers still restrict automatic replacement.

**Deletion during replay.** A peer can delete a note before the relay receives
an offline review. A rejected addition can also have queued grades of its own.
The [local projection](../packages/anki-core/native/src/sync/tombstones.rs)
withdraws the affected card and its pending single-review contributions in
one transaction. It looks up the card's schedule proposals, checks the live
history row and reverses the grade's study-day contribution. It leaves the
encrypted outbox and acknowledgement counts intact. A successful local
deletion can already have an undo in the queue, so its own acknowledgement
preserves that later local state.

**Deck metadata during review.** Grades, undos and review restores use an
[encrypted reference](../packages/anki-core/native/src/sync/review_decks.rs)
when a deck's unchanged `kind` blob exceeds 64 bytes. The authenticated
`D` marker follows any `G` and `R` markers. Both images carry the same SHA-256
digest of the uppercase hex projection. The relay sees the same version claims.
Devices keep full rows locally. A grade can merge its daily progress with a
concurrent description edit. A restore requires the original metadata to still
match. An actual description edit sends its full values. Older full-row grades
remain readable, and clients that predate `D` stop at the first compact write.

Large add-on data in the same protobuf as daily counters can still split a
single answer across upload pages. For those grades the [native journal](../packages/anki-core/native/src/sync/large_reviews.rs)
saves the history row and each affected deck's before and after daily counters
in the local database alongside the encrypted operation. This lets the owner
withdraw the contribution without opening a large packet. An upgrade rebuilds
these records once for pending grades. Partial uploads and lost responses
preserve them. The ordered acknowledgement removes them in the same transaction
as the outbox entry. Portable exports omit them. Older unmarked operations
still reconcile through their own ordered echoes.

**History identity.** Anki stores a review under its timestamp in milliseconds.
Two cards can have legitimate answers at the same instant. Before saving,
the reviewer and bulk scheduler [find a free millisecond](../packages/anki-core/native/patches/review_stamp.rs)
starting at the local time. A batch continues after its last answer. That
keeps today's grades together even if another device saved a review dated
tomorrow. The [scheduling tests](../apps/sync/test/writer-schedule.test.ts)
check both devices' daily counts and history after replay and undo.

Two offline devices can still choose the same timestamp. In keeping with
[Linear's ordered log](https://linear.app/now/rebuilding-delta-sync-read-path), the
server's sequence determines replay order. Orbit's [history projection](../packages/anki-core/native/src/sync/review_time.rs)
keeps the first row at that time and assigns subsequent accepted grades the next
available millisecond in the confirmed history. Ignore unsent rows when choosing
the slot. The original timestamp stays in the encrypted operation. The local slot
index binds the displaced row to the operation ID so Undo and conflict recovery
can verify it before changing it. Portable exports omit the index and retain the
distinct history rows. The encrypted payload prefix `R` selects this rule for new
single-review inserts and undos. Unmarked history retains its original replay rules.

**Local grade commands.** Before submission, the host supplies its random
presentation ticket as the command ID. The [receipt table](../packages/anki-core/native/src/sync/grade_commands.rs)
links it to the exact history entry, undo step and sealed operation inside the
scheduler savepoint. A matching retry can recover the original result after
restart or outbox retirement. The ticket stays off the wire to the relay and
out of portable exports. The [walkthrough](sync-walkthrough.md#what-if-i-tap-good-and-never-get-a-reply)
distinguishes this local result from server acceptance.

**Editing commands.** Paired editors bind each note update or deck rename
to a local ticket and a fingerprint of the original request. The [native command](../packages/anki-core/native/patches/commands.rs)
holds the collection lock from lookup through the operation. The edit,
sealed changes and [receipt](../packages/anki-core/native/src/sync/edit_commands.rs)
commit together. Replaying a known ticket never reapplies the original
draft over newer content. The [browser test](../apps/sync/test/tab-commits.test.ts)
drops real save replies and checks that recovery still refreshes the
other tab. No receipt is sent to the relay. Creation, deletion and
bulk edits have separate write paths and are outside this guarantee.

**Session totals.** A paired grade carries its original millisecond and sealed
operation ID in the local receipt. [Rust](../packages/anki-core/native/src/sync/review_receipts.rs)
checks that identity against the local outbox, applied operations and conflict
journal. An accepted grade may temporarily share its assigned millisecond with
a pending local answer. The confirmed row in the shadow table counts toward
the session during that gap. Undo requires a live row and the matching local
undo step. Reopening a collection cannot authorize an old undo.

The [Mac and web reviewer](../packages/anki-renderer/src/node/study/log.ts) and
[study core](../packages/anki-core/native/src/study/receipts.rs) use this
same lookup. Offline grades count immediately. If the server rejects a grade,
the session lists it separately while the comparison is open. Even a rejection
with byte-identical card data invalidates the losing device's undo. No protocol
or server schema change is needed.

A restore moves credit from the winning session to the session that recorded each
restored answer. The [local index](../packages/anki-core/native/src/sync/conflicts/receipts.rs)
checks the original sealed grades against the replacement rows in causal order.
The schedule predecessor identifies the displaced operation even when two devices
recorded an identical answer. A local choice takes effect offline. If the server
accepts a competing choice first, replay switches the visible decision and the
session follows it. Restored answers cannot use the original Undo. Older packets
that omitted an unchanged row can lack enough evidence to assign session credit.
Their card history and study totals still follow the recorded decision.

Represent counters as contributions keyed by review ID and study day. Version sibling burial,
leech tags and other side effects independently. Preserve timestamps and scheduling inputs for
audit. Order by causality and server sequence, never by device time. Test day rollover, clock
skew, filtered decks, custom schedulers and undo. Recompute local queues and projections after
apply. On iOS extend the current token and card-ID check with a content and scheduling fingerprint.

### Pairing, snapshots and media

- Pair a device with an authenticated account and approval from a trusted device or recovery
  key. Bootstrap from a verified, encrypted snapshot of the confirmed prefix through `S`,
  then pull `> S`. Include stable mappings, versions, tombstones, conflicts, media manifest
  and per-origin accepted sequence watermarks. Exclude credentials, pending overlays, local
  history and widget state. Publish the manifest only after all chunks verify.
- If both devices already hold data, retain both profiles. Preview matches and unique data,
  let the user choose the seed, and import reviewed changes from the second copy separately.
  Never silently replace either. An interrupted setup resumes in staging.
  The [local comparison command](../apps/sync/README.md#compare-two-existing-libraries)
  accepts two unlinked profiles on the same machine. It can package selected unique
  notes with their schedules, reviews and media for a separate import into a new
  enrolled copy. Changed matches, conflicting grades and the second profile's study
  sets stay in the originals. This pre-pairing step is separate from ordinary
  handoff, where the returning device resumes from its durable cursor.
- Compact only behind a verified snapshot and a declared retention floor. Keep origin
  watermarks and deduplication evidence across compaction. A stale client stages the snapshot,
  identifies already-accepted local entries, rebases remaining work, validates and swaps.
  Fence retired epochs and preserve stranded work for recovery. Test with a device offline
  beyond retention. Backups remain independent of sync.
- Store media as immutable encrypted chunks with collection-scoped content IDs. Stage and
  verify local bytes before committing references. Persist upload jobs with those references.
  Resume chunks independently, prioritize upcoming review media and verify before atomic file
  installation. Preserve both files on name collision and update references consistently.
  Garbage-collect only after checking live references, snapshots, pending jobs and recovery
  retention. Separate “changes sent” from “all media available”.
- Sync decks, note types, templates, notes, cards, schedules, review history, study settings,
  saved searches, study sets, covers and media in successive slices. Keep device preferences,
  secrets, local search history, Time Machine, open turns, widget snapshots and executable
  script approvals local. Refresh widgets from committed projections only.

### Privacy and operations

New enrollments use owner-signed grants. Each protected request checks the grant against
the enrollment key. A paired device also needs a signed invitation tied to its claim.
[Pin the public key outside the backup](../apps/sync/README.md#pin-the-signed-enrollment)
to reject an entire retired registry at startup. Restoring within the same generation still
requires the latest revocations. These signatures establish who issued a credential. A stolen
bearer credential remains usable until it expires or is revoked.

For message-level protection, use end-to-end encryption from the first wire format. Use reviewed libraries for authenticated
encryption, device signatures and key wrapping. Bind identity, generation, sequence and schema
to each envelope. Verify membership on every read, write, subscription and blob request.
The relay sees routing metadata, timing and sizes. Encrypted payloads rule out server-side
semantic merging. Define trusted-device enrollment, lost-key recovery, device revocation,
future key rotation, rollback detection and deletion before external trials. Revocation cannot
erase data already downloaded. Keep device secrets in platform secure storage such as
[Keychain](https://developer.apple.com/documentation/security/keychain-services). Review the
[key lifecycle](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html)
and threat model independently before rollout.

Monitor queue age, retries, cursor lag, conflicts, failed verifications, storage, apply time and
query fan-out. Use redacted traces without card text, media names or credentials. Provide
per-profile and service-wide pause controls that leave local capture and study functioning.

The [self-hosted backup and restore commands](../apps/sync/README.md#back-up-a-running-server)
capture the two logs and device grants together. [Recovery tests](../apps/sync/test/backup.test.ts)
cover damaged archives, queued grades and a restored server missing a previously seen change.
When the device detects different history it pauses replication and retains the local queue.

## React bindings

Make the common path one query and one command. Components express which local data they need.
The engine handles observation, persistence and replication. The proposed API below targets
React 19 on web and native. The capitalized UI elements stand for platform components.

```tsx
// Start local I/O from navigation, focus, hover or press-in. Calling twice shares work.
function openDeck(id: DeckId) {
  const deck = client.preload(queries.deck(id));
  client.prefetch(queries.firstTurn(id));
  startTransition(() => setRoute({ id, deck }));
}

function DeckRoute({ route }: { route: DeckRouteState }) {
  return (
    <Suspense key={route.deck.key} fallback={<DeckPlaceholder />}>
      <DeckScreen resource={route.deck} />
    </Suspense>
  );
}

function DeckScreen({ resource }: { resource: Resource<Deck> }) {
  const deck = useLiveQuery(resource);
  const rename = useMutation(commands.renameDeck);

  return (
    <DeckEditor
      initialName={deck.name}
      version={deck.version}
      pending={rename.pending}
      error={rename.error}
      saveAction={async (name, draftVersion) => {
        await rename.run({ id: deck.id, expected: draftVersion, name });
      }}
    />
  );
}

function SyncIndicator() {
  const attention = useSyncStatus((status) => status.attention);
  return attention ? <SyncNotice reason={attention} /> : null;
}
```

### Reads that stay visible

- Mount a stable `<SyncProvider client={client}>` per profile and generation. Route loaders,
  shortcuts and non-React code share the same client. Canonical keys include profile, epoch,
  query name, normalized arguments and page. Start independent reads together. Cancel
  superseded speculative work, retain shared readers and evict unobserved pages by byte budget.
- `preload` returns a stable handle with a cached `ready: Promise<void>` that resolves once
  an immutable local snapshot is installed. `useLiveQuery(resource, select?)` reads a warm
  snapshot synchronously. On a cold mount it calls [`use(resource.ready)`](https://react.dev/reference/react/use)
  before subscribing to the current selection. No network promise
  enters Suspense. Handle initial local read failures with a scoped Error Boundary and a retry
  that creates a fresh handle. The [mobile](../apps/mobile/src/use-library.ts) and
  [web](../apps/web/src/components/workspace/library-query.ts) libraries opt into a
  different recovery path with `initialErrorValue: null`. This lets the screen offer
  Retry on its original handle. A later failure updates only the error subscription,
  leaving the deck list and search in place. The [Chrome regression test](../apps/sync/test/library-read.test.ts)
  checks focus and input text through failure and recovery. For mount-only reads use the existing
  [`useAsyncRead`](../packages/react-hooks/src/use-async-read.ts) above the consuming boundary.
- Cache by request order. The [TypeScript cache](../packages/sync-client/src/queries/cache.ts)
  holds a bounded set of recent keys and keeps older keys only during an active
  read, subscription or optimistic edit. Releasing any of those can evict a page
  without a later navigation. React can still hold the handle in a pending
  transition, so eviction also releases the snapshot. On return, the hook calls
  `current()` to acquire the live page before reading its promise. See the
  [Chrome retention test](sync-measurements.md#cache-retention-during-react-transitions).
- Keep ready resources ready. [`useSyncExternalStore`](https://react.dev/reference/react/useSyncExternalStore)
  supplies cached, immutable snapshots with structural sharing and selector equality. Never
  suspend on a changing external-store value. External-store updates can force blocking work.
  Publish cheap snapshots only. Select counts or individual rows, and keep progress out of
  the provider value. A media tick must render zero deck rows.
- Index active queries by entity, relationship and predicate dependencies. Patch simple
  changes directly. Re-evaluate affected searches, membership, sort boundaries and statistics
  off the UI thread, including rows newly entering a page. Install related results atomically
  at one revision. Retain the previous coherent view while refreshing and fence stale results
  by generation and revision. Detect missed window events and reconcile on resume. Never retain
  another profile's data. Keep input urgent and defer expensive result changes.
- Use [Transitions](https://react.dev/reference/react/useTransition) for navigation and
  React-owned view swaps. Wrap post-await React state updates in a fresh transition when
  needed. Key a boundary only for a true identity change. Same-deck refreshes keep their
  content, focus and scroll. Preload from deep links and native navigation too.

### Actions with local semantics

`useMutation(command)` exposes a typed `run(input)`, local `pending` and recoverable `error`.
`client.mutate` resolves with the local command’s result. A paired scheduler grade can
return a log entry with an `operationId`. For diagnostics or an explicit handoff, pass it to
[`client.whenUploaded(operationId, { signal })`](../packages/sync-client/README.md#confirm-one-upload). A “ready on iPhone” claim additionally requires that phone's applied checkpoint and
relevant media receipts. Neither wait belongs in a normal Action.

- Build on [`useButtonAction`](../packages/react-hooks/src/use-button-action.ts) for synchronous
  activation claims. Serialize dependent writes by entity, allow independent actions, and
  deduplicate review submissions by turn across shortcuts and windows. Native validation
  remains authoritative. Unmount detaches the observer. It cannot cancel a committed mutation.
- For predictable changes such as renaming a deck, install one reversible optimistic patch
  keyed by command ID across subscribers. Replace it with the committed snapshot atomically.
  Roll back just that patch on a local rejection, preserving newer edits. Use
  [`useOptimistic`](https://react.dev/reference/react/useOptimistic) inside Actions for
  transient UI feedback only when the shared cache does not already project the change.
  Keep form drafts independent and pin the version from the start of editing. Use
  `useActionState` for field errors and sequential form
  submissions. Reserve [latest-wins cancellation](../packages/react-hooks/src/use-value-action.ts)
  for replaceable input such as search.
- Verify with Strict Mode, suspended rerenders, aborted navigation, hidden screens, rapid
  keyboard and touch input, two windows, stale responses and failed saves. Assert a single
  underlying read per key, no leaked observers, no fallback after first reveal on refresh,
  zero unrelated row renders and no stale draft or duplicate grade after reconciliation.

## Delivery on `next`

Each slice ends in a runnable demonstration and a gate. Use short branches targeting `next`.
Keep the existing release line independent until the opt-in rollout is ready.

| Slice                        | Deliverable                                                                                                           | Exit test                                                                                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 · Baseline and feasibility | Instrument local paths. Map writers. Prototype capture, replay and undo for one grade on both native bridges.         | Crash immediately before and after commit. Reopen to zero or one complete grade with matching outbox. Compare native state and latency to the unmodified build. |
| 1 · Local client and React   | Typed resources, changed-key events, provider, live deck query, rename and review Actions on both platforms.          | Run with a transport that never settles. Browse, save, grade, undo, quit and reopen within local budgets.                                                       |
| 2 · Two replicas             | Deterministic reducer, in-process relay, fixture snapshots, durable push/pull, duplicates and reconnect.              | Two disposable collections converge after concurrent field edits, grades, undo and process death. Compare canonical state after every drained prefix.           |
| 3 · Real devices             | Authenticated encrypted relay, pairing, initial snapshot, foreground wakes, key recovery and media.                   | Pair Mac and physical iPhone, interrupt setup, study offline, reconnect, then verify on iPad. Restore from backup and revoke a device.                          |
| 4 · Coverage and scale       | Complete writer matrix, conflicts UI, study sets, schema changes, bulk import, compaction, export and migration.      | No silent omissions. Pass large-profile budgets and an expired-cursor recovery with unsent work. Verify legacy exports and backups contain no sync secrets.     |
| 5 · Opt-in rollout           | Internal profiles, invited beta, then default for new linked profiles. Publish recovery instructions and diagnostics. | After a proposed 30-day beta, no unexplained divergence or lost commits, performance gates met, rollback drill passed and security review complete.             |

**First end-to-end demo.** Seed the same small deck on two disposable devices. Disconnect
the phone, grade and rename, kill the app after local commit, then reopen offline. Edit a
different field on the Mac. Reconnect, drop the upload response, deliver duplicate wakeups
and verify the same next eligible card, one review, matching content and intact undo rules.
Repeat with competing grades and an expired cursor. Record traces alongside the demo.

### Continuous verification

- The [seeded three-device test](../apps/sync/test/offline-scenario.test.ts) checks grades,
  deck titles and note fields against a [small independent model](../apps/sync/test/offline-scenario.ts).
  It injects lost replies, duplicates, partial replay and a phone restart. Reproduce
  failures with [the seed from the test name](../apps/sync/README.md#replay-an-offline-failure).
  Extend the model to cover out-of-order pages, stale epochs, concurrent offline chains, partial downloads,
  corrupt chunks, clock skew, disk-full errors and crashes at each durable boundary.
  The [replay test](../apps/sync/test/replay-prefix.ts) compares an uninterrupted
  reader with a fresh batch replay at every position in the concurrent history.
  The [attachment test](../apps/sync/test/offline-attachment.ts) adds and removes
  a note, card and sound on different devices. At each drained position compare
  [domain hashes](../apps/sync/test/convergence.ts) including schedules, review
  IDs, tombstones, counters, conflicts, media references and actual file bytes.
  Keep device-local IDs and caches out of the comparison. Save failing seeds.
- The [scheduling fixtures](../apps/sync/test/scheduling/seed.ts) compare a grade and
  its undo with [stock Anki](../apps/sync/test/scheduling/stock.py). The Rust relay
  orders the Mac's changes. [Node](../apps/sync/test/scheduling/exercise.ts) and
  [Swift](../apps/mobile/modules/orbit-anki/tests/SchedulingParityTests.swift) apply
  them separately so a missing grade cannot hide behind a successful undo. Compare
  the full schedule, review log and daily deck counters. For FSRS, filtered study,
  preview and rollover, compare direct iOS answers too. For custom scheduling the
  reference applies the same explicit rule to Anki's proposed answer. Only the Mac
  runs the script. The phone must receive its result without acquiring the script.
  A third desktop now joins from a [confirmed snapshot](../apps/sync/README.md#start-a-new-replica-from-a-confirmed-snapshot)
  taken after the answer. Its starting schedule and later undo must match both reference
  states. [Signed retention](../apps/sync/README.md#archive-older-collection-packets-during-restore)
  moves older encrypted packets out of SQLite. A returning device can still replay each
  decision. When an archive is unavailable, [desktop recovery](../apps/sync/README.md#recover-an-offline-desktop-from-a-confirmed-snapshot)
  and [iOS recovery](../apps/sync/README.md#recover-an-offline-iphone-from-a-confirmed-snapshot)
  share a [native recovery queue](../packages/anki-core/native/src/sync/recovery.rs).
  It verifies the original receipt prefix against a confirmed snapshot and submits
  outstanding operations through the normal relay. The attachment journal keeps its own cursor.
  Keep archived packets for other returning devices. The owner can also build
  the next snapshot from a signed receipt, verifying the prior database against the
  relay before replaying the suffix. Every generation refers to the original seed.
  [Explicit expiration](../apps/sync/README.md#expire-older-collection-packets-during-restore)
  requires a separate signature. Only a private restore removes packet blocks. The
  relay checks the minimum readable cursor before writing any part of an exchange.
- The [sync workflow](../.github/workflows/sync.yml) targets pulls into `next` and pushes
  to it that touch app, package or build paths. It runs the [Mac checks](../apps/sync/README.md#verify)
  with the Rust relay, Chrome, Electron, an [iOS simulator](../apps/mobile/README.md)
  and the [legacy sync tests](../packages/collection/test/native-sync.test.ts).
  Packaged app checks, longer fault simulations, performance runs and physical device
  traces remain separate rollout work.

### Local collections

Local-only is the default for a fresh installation and remains a permanent choice.
A user can keep studying indefinitely without a sync account, relay URL, encryption key
or remote backup. The desktop and browser workspace still use a local process to own
the database. The mobile app opens its collection directly.

The [session](../packages/sync-client/src/session/channel.ts) checks each channel's local status
before the first exchange. A local-only collection has no queue. A paired collection
that is currently offline has a durable queue, even if its pending count is zero.
Treating both as "offline" would cause pointless retries for the first and risk losing
unsent work on the second. Never remove a link file to convert a paired collection.

### Portable Anki archives

A backup should remember the grade a student just gave, even when that grade still
needs a server decision. Anki can use the current card, schedule and review history.
It has no way to replay Orbit's pending changes or reconcile a competing grade.

```text
live SQLite file + committed WAL pages
    |
    +-- live replica keeps its unsent grade, receipt and recovery data
    |
    +-- private snapshot
           |
           +-- remove Orbit tables and check the remaining schema
           +-- compact away unused pages
           +-- package today's local state for Anki
```

The [native backup and full export](../packages/anki-core/native/patches/portable.rs)
and [desktop export](../packages/anki-renderer/src/node/package/write-collection.ts)
apply the [same removal list](../packages/anki-core/src/strip-replica.sql).
When adding a table, decide how to represent its user-visible content in Anki,
then add the private table to the list. An unknown `orbit_*` object stops publication.
Keep the original profile until its changes have reached the relay. Opening a
portable backup creates an independent library and cannot resume the original queue.

The [archive tests](../apps/sync/test/export.test.ts) inspect the SQLite bytes
and verify the source queue after export. An [independent stock Anki reader](../apps/sync/test/stock-archive.py)
imports the native backup and both writers' modern and legacy packages. It checks
decks, notes, schedules and review history before and after a database check and
reopen, including the upgrade from schema 11 to 18.

### Choosing a sync mode

The [collection owner](../packages/collection/src/native/sync/mode.ts) exposes `syncOverview.mode` to desktop and browser views.
The owner checks the database before considering a saved Anki login. Keeping a second
mode preference would let it drift from the actual collection during a restore.

```text
Open the collection
  |
  +-- Orbit enrollment incomplete --> stop and recover the missing files
  +-- Orbit enrollment verified ---> orbit (also when offline or paused)
  |
  +-- No enrollment
         +-- Anki credentials present --> anki
         +-- No credentials -----------> local
```

Signing in to Anki or disconnecting changes the mode of an unpaired profile immediately.
A paired profile never creates an Anki controller. The similarly named files serve different
purposes. `orbit-sync.json` holds the Orbit link on desktop. `.orbit-sync.json` holds
legacy Anki settings. A damaged legacy file cannot prevent a paired profile from opening.
On iOS, [opening a profile](../apps/mobile/modules/orbit-anki/ios/OpenProfile.swift)
checks for local or Orbit data. There is no Anki network controller on iOS.

The [automatic sync policy](../packages/collection/src/native/sync/automatic.ts) checks
which collection owns a timer again when the timer's work reaches the queue. Restoring
an Anki backup suppresses startup sync, periodic media, follow-up media after a download,
quit sync and automatic backups for the rest of that session. Manual sync stays available.
Restarting uses the saved settings. The owner refuses to replace a paired database in
place because that could disconnect pending grades from the history they refer to.

### Transition off Anki Cloud

1. Preserve [one mode per collection](#choosing-a-sync-mode) across startup, manual
   commands, media timers, restore and quit.
2. Offer an [explicit desktop migration](../apps/sync/README.md#migrate-a-closed-anki-profile-to-orbit). Allow a final Anki sync, resolve pending full-sync decisions,
   inventory unsent changes and media, then create a restorable backup including Orbit side
   stores. Stop Anki jobs and stage a new Orbit identity from the chosen local state. Journal
   each step so a crash resumes safely. Verify counts, normalized checksums, sample reviews and
   media before cutover. Leave the old remote untouched.
3. On failure keep the original profile. After cutover preserve subsequent work by exporting
   or [forking a current local copy](../apps/sync/README.md#roll-back-to-a-local-copy-after-studying-in-orbit) before rollback. Resuming Anki requires a deliberate choice
   of copy and reconciliation. Never automatically upload an old backup over newer work.
4. Once migration and recovery succeed at beta scale, default new links to Orbit, announce
   the hosted AnkiWeb sunset and stop new hosted sign-ins. Retire hosted jobs and credentials
   after the migration window. Decide self-hosted Anki support separately. Keep local-only
   use, file import/export and the native scheduling engine available throughout.

**Decisions to validate before beta** include the competing-review recovery UX, encryption
and account recovery model, media storage quotas, snapshot retention and self-hosted support.
None needs to delay the atomic grade experiment.
