# Orbit Sync client

`@orbit/sync-client` is a [TypeScript client](src/index.ts) with no runtime dependencies.
The implementation and [public types](src/types.ts) are checked together in strict mode.
React bindings live in [a separate package](../react-hooks/src/index.ts).
Use the ESM entry point from a browser, Node, React Native or a framework adapter. Each
client owns one collection's in-memory views and one optional background sync session.

If you're new to sync, [follow one offline answer](../../docs/sync-walkthrough.md) from the
local save to the server's decision and back. The [client entry point](src/index.ts) has
a diagram of how the pieces fit together.

## Where to start reading

Follow one question at a time. [The entry point](src/index.ts) lists public
exports. [The factory](src/client.ts) wires together one profile. A view
can use the client through React, or call it directly from JavaScript.

```text
Read a deck
  useLiveQuery --> resource --> cached local snapshot --> render
                      ^
                      | invalidate
Save a grade          |
  useMutation --> mutation lane --> local owner --> receipt
                                         |
                                  durable outbox
                                         |
Send and receive                         v
  connection --> collection channel --> adapter.step()
             +-> attachment channel      |
                                         v
  waiting views <-- publication <-- saved page + counts
```

| Question                                         | Start here                                                                                       | Responsibility                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Why did a screen suspend?                        | [React live query](../react-hooks/src/use-live-query.ts) and [resource](src/queries/resource.ts) | Share the first read and keep the previous value during refresh.       |
| Why did a query reload?                          | [Query cache](src/queries/cache.ts)                                                              | Map changed keys to readers and evict unused entries.                  |
| Could a second tap grade twice?                  | [Mutation lanes](src/commands/mutations.ts) and [receipt lookup](src/commands/receipt.ts)        | Share a running command and recover a lost local reply.                |
| Who checks whether this device is paired?        | [Profile adapter](src/profile/adapter.ts)                                                        | Ask the local owner before either channel contacts the relay.          |
| Which connection is still live?                  | [Connection](src/session/connection.ts)                                                          | Attach or replace both channels together.                              |
| Why is the next request waiting?                 | [Channel](src/session/channel.ts) and [retry policy](src/session/schedule.ts)                    | Run one exchange at a time and decide when to try again.               |
| Which count can I trust after a concurrent edit? | [Local progress](src/session/local-progress.ts)                                                  | Compare asynchronous local and remote observations.                    |
| Should a renamed deck interrupt review?          | [Publication](src/session/publication.ts)                                                        | Notify readers and distinguish library changes from review changes.    |
| What happens to the next page if replay fails?   | [Exchange](src/relay/exchange.ts) and [pipeline](src/relay/pipeline.ts)                          | Discard speculative reads and continue from a durable cursor.          |
| Who can resolve a conflict?                      | [Inbox](src/conflicts/inbox.ts) and [descriptions](src/conflicts/description.ts)                 | Send a versioned choice to the owner and format the result separately. |

For storage changes, start at the [native command definitions](../anki-core/native/src/sync/request.rs),
then [dispatch](../anki-core/native/src/sync/dispatch.rs). [Profile startup](../anki-core/native/src/sync/replica.rs)
installs the [schema](../anki-core/native/src/sync/schema.sql) in a transaction.
The [relay](../../apps/sync/src/http.rs) receives sealed operations. Its
[ordering decisions](../../packages/sync-engine/src/authority.rs) happen independently of React.

## Use the same client without a server

For a local-only app, create one `createSyncClient()` per collection and skip `connect`.
React can mount `<SyncProvider client={client}>` without an adapter. The hooks still
subscribe to snapshots with `useSyncExternalStore`. The collection owner saves grades and
edits on disk. The client cache alone does not persist them.

## Connect a profile that might be local

Use [`createProfileAdapter`](src/profile/adapter.ts) when the app can open both
paired and unpaired profiles. The owner is the process with access to the
database. Give it two operations per channel. The client checks for a stored
link before the first transfer on each channel, including media.

```ts
import { createProfileAdapter, createSyncClient } from "@orbit/sync-client";

const client = createSyncClient();
const adapter = createProfileAdapter({
  collection: {
    local: () => db.orbitLocalStatus(),
    step: (wait) => db.syncOrbit(wait),
  },
  media: {
    local: () => db.orbitMediaStatus(),
    step: (wait) => db.syncOrbitMedia(wait),
  },
});
const disconnect = client.connect(adapter);
// Call disconnect() when the profile closes. If SyncProvider manages
// the connection, pass client and adapter to it and omit connect().
```

[React Native](../../apps/mobile/src/sync.ts) receives JSON strings from Expo.
[Desktop and web](../../apps/web/src/components/sync/workspace-sync.ts) receive
typed objects and pass the second argument to `step`, an `AbortSignal`, to
their local request. Both use the same [runtime checks](src/profile/progress.ts).
An app without attachments can omit `media`.

```text
local reads and mutations ----------------------> on-device collection
                                                        |
background session --> local() ---- null --------------> stay local
                                 +- counts ------------> exchange pages
                                 +- error -------------> retry local check
```

- `local()` reads saved counts even in airplane mode. Return `null` for an
  unlinked profile. Reject the promise for a locked or unreadable database.
  An incomplete reply cannot authorize a transfer.
- `step(wait, signal)` performs one bounded exchange. When `wait` is true
  the owner may leave an idle request open for peer changes. Return only
  the cursor saved on this device. Use `changed` for visible edits and
  `more` for immediately available work. A malformed page cannot advance
  the client's last confirmed position.

A linked device's queue survives restart and
retries when the connection returns. An unlinked device skips transfers even after an
online event. A missing key on a paired profile is an error. Only the owner can confirm
that a profile is unlinked. Dispose the old client when changing collections.

## Pause a profile

Call `client.setPaused(true)` to suspend both collection and attachment
transfers for this client. Local queries and mutations keep working. Read
`client.paused.getSnapshot()` or use `useSyncPaused()` in React. Resume with
`client.setPaused(false)`. This respects background state and recovery
blocks. `syncNow()` cannot override a deliberate pause.

The setting survives reconnects on the same client. To restore a preference
across process restarts, pass `{ paused: true }` to `createSyncClient` before
attaching the adapter. Storage of the preference belongs to the host. Other
clients can keep syncing. Already submitted requests can still commit, and
a final receipt can refresh the screen. For a maintenance window across
all devices, use the [relay control](../../apps/sync/README.md#pause-the-relay-for-maintenance).

### Store the setting across restarts

For a device preference, bind a [profile pause control](src/profile/pause.ts) to the local owner.
Use one per open profile. The account service controls device approval independently.

```ts
const client = createSyncClient();
const pause = createProfilePause({
  read: () => owner.readPause(), // boolean for a replica, null for a local profile
  write: (paused) => owner.savePause(paused),
  subscribe: (refresh) => owner.watchOtherWindows(refresh),
});
const release = pause.connect(client, adapter);
```

A React host passes `pause` and `adapter` to `SyncProvider` and lets it manage the connection.
Call `useProfilePause()` for the saved setting, its save action and a read retry.
Use `useSyncPaused()` for the live gate. While resuming, the gate stays closed
until the owner confirms the saved value. An unreadable setting also closes it.

```text
local read or grade ---------------------> local owner, even during restore
restore setting -> paused -> resume -> verify on disk -> both streams may run
                          -> failure -> retry read    -> respect saved setting
```

A second tab can miss a notification while asleep. The [owner](../collection/src/native/transfer-pause.ts)
checks the same setting before admitting either transfer. [Browser notifications](../../apps/web/src/components/sync/workspace-pause.ts)
ask other tabs to read the owner again. No card data or credentials travel in that message.

## Imperative JavaScript

Run this ES module from the repository root with Node 24. The example uses memory in place of a
local database so it needs no server or build step. Workspace packages import from
`"@orbit/sync-client"`. For a plain browser module run `pnpm --filter @orbit/sync-client build`
and serve the generated `dist` directory. Import from `dist/index.js` in that case.

```js
import { createSyncClient } from "./packages/sync-client/src/index.ts";

const client = createSyncClient();
let saved = { id: 1, title: "Space" };
const query = { key: "deck/1", dependencies: ["decks"], load: () => saved };
const deck = client.preload(query);
await deck.ready;

const render = () => console.log(deck.getSnapshot().title);
const unsubscribe = deck.subscribe(render);
render();

await client.mutate(
  async (title) => {
    saved = { ...saved, title };
    return saved;
  },
  "Astronomy",
  {
    lane: "deck/1",
    affects: ["decks"],
    optimistic(title) {
      const settle = deck.optimistic((old) => ({ ...old, title }));
      return (receipt) => settle(receipt ? () => receipt : undefined);
    },
  },
);

unsubscribe();
client.dispose();
```

- Give each distinct local read a stable key including its inputs. `preload` shares the
  in-flight read. `prefetch` warms it and `await client.read(query)` returns the latest
  available snapshot. Subscribe after `ready` and treat returned data as immutable.
- `client.invalidate(["decks"])` coalesces affected reads. `await deck.refresh()` waits
  for a local read. During refresh, the previous value remains readable. Check
  `deck.getError()` for a background failure. By default a failed cold read rejects `ready`.
  Call `await client.retry(query)` and get the replacement handle with `preload`.
- If a screen has its own retry UI, set `initialErrorValue: null` and include `null`
  in the query's result type. The first failure now resolves `ready` with a readable
  `null` snapshot. Read the reason with `getError()` or `useQueryError(handle)`.
  Retry with `handle.refresh()` on the same handle. After a successful read,
  a later failure preserves the last visible data and any pending optimistic edits.
  The [library test](../../apps/sync/test/library-read.test.ts) exercises both paths in Chrome.
- When a commit returns the new data, `deck.update(() => saved)` publishes it immediately.
  When the commit happened elsewhere, `await deck.invalidate()` discards a read started
  before the change and waits for the new local result.
- `mutate` resolves on local completion. Use a lane to serialize dependent writes and
  an optional unique `id` per user action to share concurrent submissions. The optimistic
  callback returns a settlement function. Failure calls it without a receipt. For a command
  that returns `void`, return an explicit receipt instead if settlement needs to distinguish
  success. Use pure projections. The client replays them after any earlier edit settles.
- The cache keeps the 128 most recently requested queries by default. Set `capacity`
  to a positive integer to tune this. Older pages stay live while observed, loading
  or carrying an optimistic edit. They expire when the last of those reasons ends,
  even if the user stops navigating. The limit counts queries. A large result
  still needs pagination.
- A route can outlive its page. React's `useLiveQuery` and `useQueryError` resolve
  the current handle automatically. In imperative code, use `await client.read(query)`
  for a single value. For a subscription, call `const page = oldHandle.current()`,
  subscribe immediately and await `page.ready` before the first read. Unsubscribe
  on exit. Dispose the client on profile replacement. An old handle cannot open
  the closed profile again.

## Recovering a lost local reply

Use the same ticket on both sides of the local bridge. Generate it once per
presentation, even if the same card will appear again in the current session.

```ts
import { submitGrade } from "@orbit/sync-client";

const steps = await submitGrade(
  turn.id,
  (ticket) => db.grade(ticket, grade, session),
  (ticket) => db.gradeResult(ticket, grade, session),
);
```

On success the helper returns immediately. If submission throws, it calls the
local lookup once. Return `null` for no matching receipt. Return the saved result
on a match, including an empty list when a restarted owner has no undo steps.
A missing receipt or failed lookup preserves the original error. No relay access
or automatic resubmission is involved. The host must store the ticket atomically
with the native grade. See [the transaction](../anki-core/native/src/sync/grade_commands.rs).

For edits, use `submitCommand`. The grade helper is an alias for the same
function. Keep the ticket with the exact draft until the local outcome is
known. Generate a new ticket if the user changes that draft.

```ts
import { submitCommand } from "@orbit/sync-client";

const saved = await submitCommand(
  ticket,
  async (commandId) => {
    await owner.saveNote({ ...draft, commandId });
    return true;
  },
  async (commandId) => ((await owner.saveNoteResult({ ...draft, commandId })) ? true : null),
);
```

Here the ordinary save returns `null` on success, so the adapter maps a
confirmed save to `true`. This reserves `null` for an unknown outcome.
Only a matching local receipt can resolve the original failure. The
[walkthrough](../../docs/sync-walkthrough.md#what-if-someone-edited-the-note-before-i-retried)
shows why reading the current note would be ambiguous.

## Confirm one upload

A local command ticket answers “did the tap save?” A paired grade also has
an operation ID for the encrypted change it created. Use that second ID for
an explicit handoff or diagnostics. Keep the next card independent of this wait.

```ts
import { createSyncClient } from "@orbit/sync-client";

const client = createSyncClient({
  uploadStatus: (operationId) => owner.call("orbitUploadStatus", { operationId }),
});
client.connect(adapter);

// Run from an explicit check after the study command has completed.
async function checkDelivery(entry, signal) {
  if (!entry.operationId) return;
  const { cursor } = await client.whenUploaded(entry.operationId, { signal });
  return cursor;
}
```

The host reads local storage. The client checks immediately, then once
per observed change in the collection's saved position until the matching
receipt exists. A pending wait creates no timer or network request. It
can span a pause or reconnect. Pass an `AbortSignal` to stop waiting if
the caller leaves. Disposing the client releases all waits. Neither action
deletes the saved change. A missing host, unpaired profile, unknown ID or
unreadable receipt rejects the wait.

The receipt means this replica replayed the operation at the given position
in the relay's log. A retained alternative has a position too. Check the
review log to learn whether the grade counts. Media and other devices can
still be catching up. For a large operation pass the original logical ID
from its local save. Fragment IDs identify only individual transfers.

[Client tests](test/upload.test.js) cover cancellation and slow reads.
[Replica tests](../../apps/sync/test/upload-receipt.test.ts) cover shutdown
before upload, lost replies and separate study sessions.

## Background replication

```js
import { createRelayAdapter, createSyncClient } from "@orbit/sync-client";

export function openReplica({ url, token, store }) {
  const client = createSyncClient();
  client.connect(createRelayAdapter({ url, token, store }));
  return client;
}
```

The host owns durability, encryption and merge rules. Commit the local edit and sealed
outbox entry in **one transaction**. `store.pending(limit)` returns `{ cursor, packets }` in
commit order. Respect the caller's limit or use the standard maximum of 64.
`store.apply(cursor, packet)` authenticates and applies one entry, commits
the cursor with it, and returns `{ changed: ["decks"] }` with affected keys. Acknowledge
local packets when their echoes apply. `store.status()` returns `{ cursor, pending, conflicts }`.
The [native implementation](../anki-core/native/src/sync/mod.rs) and
[collection adapter](../collection/src/native/orbit-sync.ts) implement this contract.

A host may implement `store.applyGroup(entries)` to share a short transaction
across consecutive small operations. Return `{ applied, changed }` for exactly
the committed prefix, or zero applied entries to use `apply` for the first
one. Retain the individual server decisions and transaction order. Yield to
local commands between groups. If a group stops before entry 42, return
the count and changed keys through 41. The adapter tries 42 next. A disk
or scheduling failure should throw an ordinary error. After partial progress
the adapter publishes the committed changes with `more: true` and tries the
failed entry first on the next step.

If the collection cannot verify the encrypted operation itself, roll back
that entry and throw `new InvalidSyncPacket()` from `store.apply`. The adapter
returns `cursor: 41`, `invalidPacket: 42` and `more: false`. Readers still get
the changes through 41. The session shows the recovery message through
`describeSyncUpdate` and waits for `client.syncNow()` or a new session.
For an ordered attachment that fails authentication or header validation,
throw `new InvalidSyncPacket("media")` from the media store's `apply`.
`describeMediaRecovery` identifies the attachment position. Files installed
earlier in that page still notify their subscribers. Collection sync continues.
A failed optional preview falls back to ordered replay. Initial snapshot
downloads have their own retry queue and no numbered log position.
Keep the outbox intact, even if the relay already accepted an upload.
See the [worked example](../../docs/sync-walkthrough.md#what-if-the-ids-match-but-my-phone-cant-read-an-edit).

When the relay negotiates compact deltas and there is more history to read,
`step()` can [request one more page](src/relay/read-ahead.ts) while the host applies
the current one. By default it only reads when behind the server. A new
upload takes priority over a buffered pull. Set `readAhead: false` to
disable these pulls.

For a durable, append-only outbox with `pendingAfter`, set `uploadAhead: true`
to overlap the next upload with local replay. This defaults to off for
custom stores. Orbit enables it for linked collections. Once the server
orders a page of at least 64 of this device's own changes through its head,
the adapter may submit the next batch before `step()` returns. The next
step rechecks the cursor and the exact submitted prefix. Later appends
stay queued. A failed or partial commit discards the response. Aborting
a request cannot undo server storage, so retries must reuse the original
IDs and bytes. Only replay can retire a mutation or invalidate a view.

The cursor counts packets. Pending counts logical operations. A large operation
may span many pages. Its intermediate packets return an empty `changed` list, so
the visible review turn and cached queries stay intact. Only its final packet
can publish content or retire the local operation.

The collection adapter uses [protocol 6](../../apps/sync/README.md#upgrade-a-linked-collection).
The server supplies `verdict` on received packets. Outbound submissions contain
only an ID and authenticated body. A successful push lets the client remember
the last stored packet ID and the server checkpoint. A restart can safely
resend the same IDs.

Implement `store.pendingAfter(id, limit)` to send new edits during long pulls.
Return the same shape as `pending` with the actual durable cursor and the next
contiguous batch **after** that ID in local commit order. Return no packets
if the ID is missing or belongs to an incomplete operation. Stores without
this method wait for the previous batch's checkpoint before sending again.

The [upload window](src/relay/upload-window.ts) allows one follow-up upload
alongside a buffered read. The upload asks for changes from the last known
server head to avoid downloading the same history twice. Only the contiguous
read reaches `apply`. Even if the upload already returned a conflict, the
local version remains pending until replay reaches the server decision.

The host always supplies lowercase hex and receives lowercase hex, including
when using `exchange()` directly. The adapter negotiates Base64 transfer with
supporting servers when the JS runtime provides native typed-array codecs or
Node's Buffer. A failed exchange retries with the original format. Hosts with
neither API can use the same adapter without adding a polyfill. See the
[wire format](../../apps/sync/README.md#protocol-and-limits) for details.

Collection and media stores can return `checkpoint` with `cursor` from
`pending` and, where implemented, `pendingAfter`. Orbit's native store always supplies the
[fingerprint of the ordered IDs](../../apps/sync/README.md#protocol-and-limits).
Compute it as part of each local apply transaction. A server response can
start the next download early but cannot supply a durable checkpoint.
Stores that omit the field have only the older numeric cursor check.

HTTP 507 sets `serverStorageFull` on the affected stream. The collection and
attachment hooks expose separate warnings via `useSyncStatus(describeSyncUpdate)`
and `useMediaStatus(describeMediaRecovery)`. The client keeps updating local
counts while paused. A foreground transition or a new grade won't trigger
another upload. After the owner [makes room](../../apps/sync/README.md#limit-database-growth),
call `client.syncNow()` or reopen the session. Return the original IDs and
encrypted bytes from `pending` until ordered replay acknowledges them.

HTTP 412 sets `historyMismatch` and pauses the affected stream.
`useSyncStatus(describeSyncUpdate)` shows a collection warning and its live
pending count. `useMediaStatus(describeMediaRecovery)` gives the separate
attachment recovery action. Editing still works. Once the server owner
[restores the matching log](../../apps/sync/README.md#recover-from-a-history-mismatch),
call `client.syncNow()`. A checked request rejected with HTTP 422 produces
the server update notice. The adapter never retries without the fingerprint.

A collection 426 sets `updateRequired` to `"app"` or `"server"`. Subscribe with
`useSyncStatus(describeSyncUpdate)` or call `describeSyncUpdate(client.getSnapshot())`.
The notice includes the pending count. Reads and edits continue locally and
`lastSync` stays unchanged. An outdated app pauses until explicit retry or
restart. For an older server the session retries once per minute, on reconnect
or on `client.syncNow()`. The sender never downgrades the collection protocol
or reseals saved work to bypass the version check.

A relay 401 sets `accessDenied` and `offline` on the affected channel. Background
requests pause. Local writes still update the pending count and the last successful
sync time stays intact. Once the owner confirms an expired session, call
`client.syncNow()` to retry both channels. Transient failures back off automatically.
Use the adapter's `subscribe(wake, online, visible)` to call `wake()` after local writes
outside `mutate`. Offline writes update local counts and keep the current retry
deadline. Call `online()` when connectivity returns to try immediately. Call
`visible()` when a window returns to the foreground while the session has
kept running. This shortens an offline retry without disturbing a healthy
connection or the timer for a server upgrade. All three respect an access pause. Subscribe to the client itself
for sync status. `setActive(false)` pauses requests. `disconnect()` detaches the adapter
and leaves local queries usable. `dispose()` ends the client lifetime.

Orbit web keeps secrets in its private collection process. Use the
[profile adapter](#connect-a-profile-that-might-be-local) when the host already
handles transport. Use `createRelayAdapter` inside an owner that needs to exchange
sealed packets with the Rust relay. See the [self-hosting guide](../../apps/sync/README.md)
for limits.

### Pending changes

For a quiet library indicator, read `client.pendingNotice.getSnapshot()` and
subscribe through `client.pendingNotice.subscribe(render)`. In React, call
`usePendingNotice()` under the existing provider. Both read the same string.
It stays empty for a quick save. Once the outbox has ten operations or has
remained nonempty for ten seconds, the count follows each confirmed page
until the outbox drains. An access pause hides the message so the host can
show its recovery action. The timer belongs to the client, so opening the
library after studying doesn't restart the delay.

For detailed diagnostics, `client.getSnapshot().pending` reports the latest
observed count without that display delay. Implement `adapter.local()` using
a local read independent of transport. If a write hasn't received a fresh
page after 100 ms, the client samples that count even while a request hangs.
Writes share the scheduled check. During backoff the client checks locally
on each write, leaving the retry schedule alone. An idle poll that returns
local progress after cancellation should set `interrupted: true` and `more: true`.
This preserves the last successful connection time.

### Offline comparisons

Pass an optional local host with `inspect(before)` and `resolve(decision)` to the
client. The adapter can implement `local()` to hydrate the cursor, pending count
and unresolved count before the first successful network exchange. The client
reads them again on disconnect errors and offline writes, independently of
network retries. `createRelayAdapter` provides this via `store.status()`.

```js
const client = createSyncClient({ conflicts: host });
const page = await client.conflicts.inspect();
if (page.next !== null) showOlder(() => client.conflicts.inspect(page.next));
for (const entry of page.entries) {
  const { id, version, canRestore } = entry;
  const decide = (choice) => client.conflicts.resolve({ id, version, choice });
  showComparison(entry, {
    keep: () => decide("keep"),
    restore: canRestore ? () => decide("restore") : undefined,
  });
}
```

The host checks the preview version and commits the decision locally. If the
preview expired, read again before offering another choice. Never retry with
a different version on the user's behalf. React hosts share `useConflicts()`
for the page, actions and refresh behavior. Render the strings returned by
`describeConflict(entry)` as text. They may contain user-authored HTML.

One comparison can represent multiple linked answers. When present,
`entry.retainedReviews` contains them in schedule order. `entry.retained`
remains the last one for single-rating consumers. Present the entire sequence
before offering a decision. The host reconstructs it from the encrypted archive
and checks all steps against the preview. A late step can change the comparison
without changing the unresolved count. `useConflicts()` follows cursor progress
while the inbox has unresolved changes.

For a single card, use `client.conflicts.inspect(null, cardId)` or
`useConflicts(cardId)` with the decimal card ID as a string. Pass the same
ID with every older page, for example `client.conflicts.inspect(page.next, cardId)`.
The collection filters before pagination. A page's `total` counts open branches
for that card. A decision's `remaining` counts the whole collection so closing
the last comparison for one card leaves other notices intact. Display
`describeRetainedAnswers(page)` next to the active log. Keep these alternatives
out of the review count and charts until the collection reports a replacement.

### Independent media transfers

An optional `adapter.media` implements the same one-page interface. It has a separate
request, cursor, retry timer and observable state. The client manages both connections
through `syncNow`, `setActive`, `disconnect` and `dispose`.

```js
const media = createRelayAdapter({ url, token, store: mediaJournal, channel: "media" });
const disconnect = client.connect({ ...collectionAdapter, media });
const stop = client.media.subscribe(() => {
  const { pending, receiving, seedRemaining, offline } = client.media.getSnapshot();
  showTransferStatus(pending, receiving, seedRemaining ?? 0, offline);
});
```

Call `stop()` to detach the listener and `disconnect()` to stop both sessions. The
[media adapter](../collection/src/native/orbit-media.ts) counts saved attachment jobs and
queued encrypted chunks in `pending`. This is a work count, which can increase
when a large job turns into several chunks. Incomplete incoming files have
their own `receiving` count. After publication, it invalidates `media` and
`media:<filename>` queries. A partial download leaves local query snapshots intact.
In React, `useMediaStatus(state => state.revision ?? 0)` observes installations while
ignoring transfer progress.

Use `useMediaStatus(describeInitialMedia)` for a short progress label or
`useMediaStatus(s => s.seedRemaining ?? 0)` to show how many initial files
are still missing. The native host supplies this from disk through `media.local()`
before a successful connection. A media store can return a `seed` ciphertext
digest with its pending page and implement `seedChunk(id, bytes)` to authenticate
and checkpoint the object. Only return changed keys when a complete verified
file becomes visible. `seedFailed(id)` lets the store reschedule a bad object.
Initial downloads can advance the media revision while the log cursor stays at
zero. Use the revision for rendering and the cursor for ordered replay.

An optional `preview(head, entries, headCheckpoint)` handler can show a
verified image before its place in the ordered download. Store a separate
`receipt: { cursor: head, checkpoint: headCheckpoint }` with the installation.
Return it on pending pages until replay reaches that position. Continue to
derive the local `checkpoint` from the chunks actually saved in order. The
[worked example](../../docs/sync-walkthrough.md#6-why-can-i-see-a-picture-before-all-the-files-arrive)
shows why a restart needs both positions.

For a single rendered card, `useMediaRevision(html)` subscribes only to the image
and audio references on that face. The imperative equivalent is
`mediaView(client.media, html)`, which exposes `subscribe` and `getSnapshot`.
Pass the installed `media:<filename>` keys in the local adapter's page to enable
this filtering. No media subscription starts an upload or waits for the network.
The host can use the scheduler's next notes to prioritize transfers independently
of React. See [review prefetch and privacy](../../apps/sync/README.md#attachment-sync).

Use `reviewMediaNames(html, audioFiles)` to get the local filenames to check.
Pass literal filenames from any extracted audio playlist. Include the question
after reveal, even if the back template hides it. The [shared hook](../react-hooks/src/use-review-media.ts)
accepts a stable array of those names, a media revision and a stable async
function that checks local disk. Its `ready` flag gates automatic actions.
Use `warning` to offer deferral alongside the manual controls. The check
never fetches attachments. The [web host](../../apps/web/src/components/sync/review-media.ts)
listens to installation events from the primary window. The [iOS host](../../apps/mobile/src/review-media-notice.tsx)
subscribes to the same client's media store.

## From a peer edit to a React render

Say a phone grades a card while a laptop displays the library. The laptop
already has a copy of that collection. A live query reads the copy. Its
subscription tells React when the result of that read might have changed.

```text
Phone              Rust relay             Laptop
local grade -----> order the edit ------> waiting request returns
                   check its version                |
                                                    v
                                         apply decision in SQLite
                                                    |
                                         refresh affected queries
                                                    |
                                         publish the new snapshot
                                                    |
                                         React reads the selection
```

The idle request is a long poll. The server can reply as soon as a change
arrives. The timeout lets a quiet device renew the request. The timeout
does not set the normal delay between an edit and its arrival.

```tsx
// Prepare once per open profile. readLibrary reads this device's database.
const library = client.preload({
  key: "library",
  dependencies: ["collection"],
  load: readLibrary,
});

function ReviewedToday() {
  const reviewed = useLiveQuery(library, (view) => view.reviewed);
  return <span>{reviewed} reviewed today</span>;
}
```

The key shares a cached read. The dependencies tell the client which
committed changes to follow. Use `collection` for a whole-library view or
when the host cannot always identify individual rows. A narrower query
can watch `notes:[1]` if its adapter reliably reports that key. A page
matching two dependencies still runs the loader once. An acknowledgement
with no changed rows leaves the query alone. The selector above returns a
number, so a deck rename alone does not change its selected snapshot.

A warm query stays visible during a local reread. If another update arrives
mid-read, discard that result and read again before publishing. The
[Chrome regression test](../../apps/sync/test/live-library.test.ts) holds
a rename result until a later grade has arrived. The [web workspace](../../apps/web/src/components/workspace/use-library.ts)
also accepts owner and other-tab notifications. The [mobile library](../../apps/mobile/src/use-library.ts)
subscribes directly to `collection`.

An offline or suspended client catches up on reconnect or resume. A server
decision can preserve a competing answer for comparison without replacing
the accepted grade. The [active reviewer](../../apps/sync/test/review-window.test.ts)
protects the face someone is already reading.

## React 19

Create the client, adapter and local query handle once per collection, outside render.
Mount one `SyncProvider` to manage the connection. Pass `active` to follow app foreground
state. The provider detaches on unmount and leaves client disposal to the host.

```jsx
import { Suspense } from "react";
import { SyncProvider, useLiveQuery, useSyncStatus } from "@orbit/react-hooks";

function Deck({ handle }) {
  const title = useLiveQuery(handle, (deck) => deck.title);
  const offline = useSyncStatus((state) => state.offline);
  return (
    <h1>
      {title}
      {offline && " · Offline"}
    </h1>
  );
}

export function Workspace({ client, adapter, handle }) {
  return (
    <SyncProvider client={client} adapter={adapter}>
      <Suspense fallback="Opening local deck…">
        <Deck handle={handle} />
      </Suspense>
    </SyncProvider>
  );
}
```

`useLiveQuery` uses React's `use` for the initial local promise and `useSyncExternalStore`
for subsequent snapshots. Place an error boundary above the cold read. `useQueryError`
observes background failures. `useMutation(command, options)` exposes `run(input)`, `pending`
and `error` for a local React Action. The returned promise retains the command result.
Use `useSyncStatus(state => state.revision ?? 0)` to observe changes to the
local collection. For an active review, select `state.reviewRevision ?? 0`
instead. An edit to a different note still invalidates the library and
publishes its keys. A local owner can return `reviewChanged: false` when the
queue, undo history and issued turn all survived the page. Omitting this hint
rechecks the review on every changed page. Upload acknowledgements can advance
the cursor without changing either revision.
The [iOS reviewer](../../apps/mobile/src/use-review-changes.ts) defers this check while
a grade is pending and preserves a valid turn's start time and revealed face.

See [mobile library reads](../../apps/mobile/src/use-library.ts) and
[review actions](../../apps/mobile/app/review.tsx).
