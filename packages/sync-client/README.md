# Orbit Sync client

`@orbit/sync-client` is a [TypeScript client](src/index.ts) with no runtime dependencies.
The implementation and [public types](src/types.ts) are checked together in strict mode.
React bindings live in [the optional React entry](src/react/index.ts).
Use the ESM entry point from a browser, Node, React Native or a framework adapter. Each
client owns one collection's in-memory views and one optional background sync session.

If you're new to sync, [follow one offline answer](../../docs/sync-walkthrough.md) from the
local save to the server's decision and back. The [client entry point](src/index.ts) has
a diagram of how the pieces fit together.

## Live tables

Use `defineTable` when the local database exposes committed changes. Bind it
once per open profile. The same query works with `client.read`,
`client.preload` and React's `useSyncQuery`.

```ts
import { defineTable } from "@orbit/sync-client";

type Job = { id: string; priority: number; done: boolean };
const jobs = defineTable<Job>({
  name: "jobs",
  primaryKey: "id",
  read: (signal) => db.readJobs(signal),
  subscribe: (listener) => db.onJobsCommitted(listener),
});

const next = jobs.where("done", "=", false).orderBy("priority", "desc").limit(10);
const page = client.preload(next);
await page.ready;
await client.mutate(saveJob, job); // No list of affected queries.
```

Here `db` is the host's local adapter. Its subscription returns an unsubscribe
function. Deliver one ordered batch per committed transaction, including
peer replay. Send `{ after }` for inserts, `{ before, after }` for updates and
`{ before }` for deletes. Use complete immutable rows, a unique primary key
and finite numbers. Never emit on rollback. If the bridge only detects
a table change or loses event ordering, call the listener without arguments
to reread. See the [SQLite integration test](test/table-sqlite.test.js).

The first read filters and sorts a local snapshot. Subsequent batches
check changed rows and publish at most once per query. Equal sort values
use ascending primary key order. A full window may need another local
read to find the next row after a deletion. Reads racing a commit retry
before publishing. A cache eviction or client disposal releases the observer.

When the adapter only knows which tables changed, register one feed with
`createSyncClient({ subscribeTables: listener => db.onCommit(listener) })`.
A commit such as `["jobs", "assignments"]` causes one local read per matching
active query. A table observes its own name automatically. For a computed
report, declare additional inputs once with `observes`. Mutations never
need to know which screens are open. This works with sync disconnected.

    SQLite transaction -> committed names -> TypeScript matches dependencies
                                              -> local read -> React snapshot
    Complete row batch ----------------------> update matching rows directly

The optional [SQLite adapter](sqlite/src/lib.rs) records temporary markers
on the writer connection. Install it after opening the schema and drain it
after each serialized operation. A rollback removes markers along with the
writes. Another connection needs its own observer.

### Ordered row batches

A writer can opt into [row tracking](sqlite/src/rows.rs) for selected
columns. Include the primary key and all fields the query returns. The
bridge forwards the result of `take_batch` to the client in commit order.

```rust
observe_rows(db, "jobs", &["id", "priority"])?;
// After the serialized write has committed, before the next command
let batch = take_batch(db)?;
```

```ts
const client = createSyncClient({
  subscribeTables: (notify) => db.onCommit(({ tables, rows }) => notify(tables, rows)),
});

type Job = { id: number; priority: number };
const jobs = defineTable<Job>({
  name: "jobs",
  primaryKey: "id",
  read: (signal) => db.readJobPriorities(signal),
  isRow: (v): v is Job =>
    typeof v === "object" &&
    v !== null &&
    "id" in v &&
    Number.isSafeInteger(v.id) &&
    "priority" in v &&
    Number.isSafeInteger(v.priority),
});
```

Use one ordered source per query. A complete batch lets the client apply
the same filters and ordering it used for the initial snapshot. For a
derived query, `observes: [{ table: "jobs", columns: ["priority"] }]` skips
a reread only when the batch proves every priority stayed unchanged.
Use plain table names if the delivery channel can reorder or lose events.

SQLite tracks up to 128 changes per drain across all observed tables. A
larger batch, binary value, floating point value, integer outside the JS
safe range or text field over 512 bytes drops all row images for that drain.
The table names still trigger local reads. Use ordinary writes or UPSERT.
SQLite REPLACE can hide implicit deletes when recursive triggers are off.

See the [100,000-card comparison](bench/README.md) for the trade-offs
between rereads, maintaining a list and maintaining a single count.

This API covers single-table views. Use the query groups below for opaque
loaders, joins and aggregate reports without a row feed.

### Combine local queries

Use `defineView` for a screen that must publish several results together.
The client builds a reverse index when it preloads the view. Each input
contributes its dependencies. An adapter that calls another library can
declare its hidden inputs once.

```ts
const teams = defineTable({ name: "teams", primaryKey: "id", read: readTeams });
const board = defineView("board", [teams, next], (teams, jobs) => ({ teams, jobs }));
const page = client.preload(board);
```

    "teams" --> { board, directory }
    "jobs"  --> { board, inbox }

    commit ["teams", "jobs"] --> { board, directory, inbox }

The set union schedules one read of the board even when both tables
changed. Inputs run in parallel and publish together. If a commit arrives
during the read, the resource discards the obsolete result and retries.
The view listens to the client's table feed. It does not install the inputs'
standalone subscriptions or incrementally maintain a join. Use a separate
view key for each combination of parameters.

## Share a query between JavaScript and React

A [query group](src/query-group.ts) describes which local views to refresh
and which commands must run in order. The [server schema](../../apps/sync/src/schema.rs)
owns the portable records and operation rules. A view can combine many records.

```ts
import { defineQueryGroup } from "@orbit/sync-client";

const inbox = defineQueryGroup({ topic: "messages", order: "byKey" });
const recent = inbox.queryOptions({ key: ["recent"], load: readLocalMessages });
const messages = await client.read(recent);
await client.mutate(saveDraft, draft, inbox.mutationOptions([draft.id]));
```

With a `SyncProvider` for the same client, `useSyncQuery(recent)` reads the
same cached snapshot. Only the first local read can suspend. For a menu,
Use `useQuerySnapshot(recent)` for an inline view that can render while data
loads. It returns `{ data, error }` without suspending. Pass `null` to unsubscribe
and clear the visible result immediately.

`useLazyQuery(recent)` waits for `open()` before subscribing. Closing the menu
or changing its query key keeps it closed when a late reply arrives.

Cached queries normally refresh on every matching change. For an expensive
menu, set `refreshWhenInactive: false` in its query options. Once the last
subscriber, read and optimistic edit have finished, the next change evicts
the cached result. Reopening reads current local data once, even after a
long catch-up. A retained imperative handle can rejoin with `handle.current()`.

Only share declarations between profiles. Each open profile owns a separate
client and cache. [Orbit's shared defaults](../study-sync/src/queries.ts)
use the notification topics generated by the Rust server.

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

| Question                                         | Start here                                                                                             | Responsibility                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| Why did a screen suspend?                        | [React live query](../sync-client/src/react/use-live-query.ts) and [resource](src/queries/resource.ts) | Share the first read and keep the previous value during refresh.       |
| Why did a query reload?                          | [Query cache](src/queries/cache.ts)                                                                    | Map changed keys to readers and evict unused entries.                  |
| Could a second tap grade twice?                  | [Mutation lanes](src/commands/mutations.ts) and [receipt lookup](src/commands/receipt.ts)              | Share a running command and recover a lost local reply.                |
| Who checks whether this device is paired?        | [Profile adapter](src/profile/adapter.ts)                                                              | Ask the local owner before either channel contacts the relay.          |
| Which connection is still live?                  | [Connection](src/session/connection.ts)                                                                | Attach or replace both channels together.                              |
| Why is the next request waiting?                 | [Channel](src/session/channel.ts) and [retry policy](src/session/schedule.ts)                          | Run one exchange at a time and decide when to try again.               |
| Which count can I trust after a concurrent edit? | [Local progress](src/session/local-progress.ts)                                                        | Compare asynchronous local and remote observations.                    |
| Should a renamed deck interrupt review?          | [Publication](src/session/publication.ts)                                                              | Notify readers and distinguish library changes from review changes.    |
| What happens to the next page if replay fails?   | [Exchange](src/relay/exchange.ts) and [pipeline](src/relay/pipeline.ts)                                | Discard speculative reads and continue from a durable cursor.          |
| Who can resolve a conflict?                      | [Inbox](src/conflicts/inbox.ts) and [descriptions](../study-sync/src/description.ts)                   | Send a versioned choice to the owner and format the result separately. |

For storage changes, start at the [native command definitions](../anki-core/src/sync/request.rs),
then [dispatch](../anki-core/src/sync/dispatch.rs). [Profile startup](../anki-core/src/sync/replica.rs)
installs the [schema](../anki-core/src/sync/schema.sql) in a transaction.
The [relay](../../apps/sync/src/http.rs) receives sealed operations. Its
[ordering decisions](../../packages/sync-engine/src/authority.rs) happen independently of React.

## Use the same client without a server

For a local-only app, create one `createSyncClient()` per collection and skip `connect`.
React can mount `<SyncProvider client={client}>` without an adapter. The hooks still
subscribe to snapshots with `useSyncExternalStore`. The collection owner saves grades and
edits on disk. The client cache alone does not persist them.

## Connect a profile that might be local

Use [`createProfileAdapter`](src/profile/adapter.ts) when the app can open both
paired and unpaired profiles. Each channel exposes a local status read and a
transfer step. On Expo, `createExpoAdapter` builds both channels from the
local database module and the shared relay client.

```ts
import {
  createExpoAdapter,
  createExpoProfile,
  type ExpoProfile,
  type ExpoSyncModule,
} from "@orbit/sync-client/expo";
import { requireNativeModule } from "expo";

const db = requireNativeModule<ExpoSyncModule & ExpoProfile>("OrbitAnki");
const { client, pause, attachments } = createExpoProfile(db);
const adapter = createExpoAdapter(db);
const disconnect = pause.connect(client, adapter);
// On close, call disconnect() and client.dispose().
```

The [Expo entry](src/expo/index.ts) accepts the app's local module. Create one adapter
per open profile. It reads local counts before starting either channel, so an
unpaired profile can study without a network request. The module must implement
[collection](src/expo/collection.ts) and [media](src/expo/media.ts) operations.
A collection-only host can pass `collection: createExpoCollection(db)` to
`createProfileAdapter`. The package root has no dependency on Expo.

[The profile](src/expo/profile.ts) connects the local table feed, upload receipts,
review comparisons and attachment history. It can inspect stored versions while
transfers are paused. Both channels use the shared relay pipeline and
[portable packet encoding](src/relay/binary-codec.ts). On Hermes, the app imports
`Buffer` from `react-native-nitro-buffer` and passes `selectBinaryCodec({}, Buffer)`
to the Expo adapter and snapshot installer. This keeps the native dependency
in the app and avoids installing a global polyfill.

The [native request adapter](src/expo/connection.ts)
passes a request ID, URL, headers and optional JSON body to the open profile.
The native module validates the endpoint, attaches the bearer credential, refuses
redirects and cancels a request by ID. Only sealed packets cross this boundary.
The [study core](../anki-core/src/study/review.rs) owns the phone’s
review token and watch. Desktop passes its watch with each replay or
conflict resolution. Rust checks both under the collection lock, retires
its stale token and returns `turnInvalidated` so desktop can retire its own
token before yielding. [ReplayChanges](src/relay/preparation.ts) combines
that verdict with scheduler changes across the whole page. A local write
can still interrupt an idle poll. The media actor
keeps the current review text, staging paths and seed key private. It hands
sealed chunks to the shared [Rust journal](../anki-core/src/media/journal.rs).
The [installer](../anki-core/src/media/install.rs) can resume between a
rename and a database commit, and preserves intervening edits. Keep those
decisions in one place on both desktop and mobile.

For initial enrollment, [publishExpoSnapshot](src/expo/enrollment.ts) reads one
sealed object at a time through the app's Expo FileSystem adapter. Publication
keeps the original nonce and staged plan through an interrupted response.
For pairing, rotation and rebuilds, call [`installExpoSnapshot`](src/expo/snapshot.ts)
with the local module, the installation mode and the invitation code or file URI.
The module creates a staged copy. The client verifies its confirmed history and
[replays stranded edits](src/relay/recovery.ts) with the same loop as desktop before asking the module to publish it. On failure
the module discards only the staged copy.

[Desktop and web](../../apps/web/src/components/sync/workspace-sync.ts) reach
the same relay client through their local owner. All hosts share
[runtime checks](src/profile/progress.ts) for local counts and completed steps.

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
  If a peer update already started a new local read, `handle.ready`,
  `client.read(query)` and Suspense all join that attempt. A promise saved
  from the failed attempt stays rejected. Retrying a warm query refreshes it
  in place, so readers keep the same subscription.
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
import { submitGrade } from "@orbit/contracts/study-review";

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
with the native grade. See [the transaction](../anki-core/src/sync/grade_commands.rs).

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

The owner chooses how long it can prove a command succeeded. Orbit's
[local-only collection](../../docs/sync-walkthrough.md#what-if-i-never-turn-on-sync)
can confirm the last 128 ticketed grades and 128 ticketed edits independently
until close or pairing. Paired receipts survive reopening. Once proof expires, return `null`
so the caller retains its original error.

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
The [native implementation](../anki-core/src/sync.rs) and
[collection adapter](../collection/src/native/orbit-sync.ts) implement this contract.

A host may implement `store.applyGroup(entries)` to share a short transaction
across consecutive small operations. Return `{ applied, changed }` for exactly
the committed prefix, or zero applied entries to use `apply` for the first
one. Retain the individual server decisions and transaction order. Yield to
local commands between groups. If a group stops before entry 42, return
the count and changed keys through 41. The adapter tries 42 next. If sync
pauses while the group is being checked, the client publishes any saved
changes and waits for resume before starting an individual retry. A disk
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
If a local write fails partway through an attachment page, both hosts report
the files already installed and defer optional previews. Retry starts from
the journal, which can have the last packet even when its file still needs
to be moved into place. When that move succeeds, the host tells subscribers
which files changed before making another request. An open card can show
the recovered file offline while the last successful sync time stays the same.
A failed preview falls back to ordered replay. Initial snapshot downloads
have their own retry queue and no numbered log position.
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

An upload can overlap the next download. If both responses report a
fingerprint at the same log position, the fingerprints must match.
[Parallel history tests](test/parallel-history.test.js) check that a
mismatch pauses before applying either reply. A temporary error on the
other request cannot turn an explicit refusal into an automatic retry.
The local outbox stays intact until ordered replay confirms each edit.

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
Use the adapter's `subscribe(wake, online, visible, progress)` to call `wake()` after local writes
outside `mutate`. Offline writes update local counts and keep the current retry
deadline. Call `online()` when connectivity returns to try immediately.

Call `progress()` if another session sharing this database applied an
upload acknowledgment. The client asks `local()` for fresh counters without
interrupting a healthy poll, skipping backoff or resuming paused transfers.
This can resolve `whenUploaded(id)` through a new receipt lookup. An event
alone never proves delivery. Send a signal between sessions and read the
actual counts from the owner. Do not forward counters or operation IDs.

When another session also changed visible data, call
`progress({ keys, activeChanged })` on the affected channel. This immediately
invalidates matching queries and advances the local revision, even for a
file installed at the same cursor. Set `activeChanged: false` for a collection
change that leaves the active view untouched. The receiver never calls
`adapter.changed` in response, so two tabs cannot bounce the event back and
forth.

```text
tab A grades offline -> pending 1 -> waits for confirmation
tab B uploads        -> echo      -> signals progress to A
tab A reads local    -> pending 0 -> checks the requested operation ID
```

A network change can reach the app before the old upload reports its
failure. The client lets that upload finish because the relay may already
have committed it. Repeated reconnect signals during one upload cause a
single follow-up. If the old request fails, the follow-up starts immediately
without publishing a stale offline warning. If the new attempt also fails,
normal backoff applies. A server refusal still takes effect.

```text
upload A ---- online ---- save B ---- old socket fails
                                          |
                                          +--> retry A and B
                                               relay recognizes A by ID
```

Call `visible()` when a window returns to the foreground while the session has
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
a different version on the user's behalf. Orbit React hosts share `useConflicts()` from `@orbit/study-sync/react`
for the page, actions and refresh behavior. Render the strings returned by
`describeConflict(entry)` as text. They may contain user-authored HTML.

One comparison can represent multiple linked answers. When present,
`entry.retainedReviews` contains them in schedule order. `entry.retained`
remains the last one for single-rating consumers. Present the entire sequence
before offering a decision. The host reconstructs it from the encrypted archive
and checks all steps against the preview. A late step can change the comparison
without changing the unresolved count. `useConflicts()` follows cursor progress
while the inbox has unresolved changes.

For a single card, use `inspectStudyConflicts(client.conflicts, null, cardId)` or
`useConflicts(cardId)` with the decimal card ID as a string. Pass the same
ID with every older page, for example `inspectStudyConflicts(client.conflicts, page.next, cardId)`.
The collection filters before pagination. A page's `total` counts open branches
for that card. A decision's `remaining` counts the whole collection so closing
the last comparison for one card leaves other notices intact. Display
`describeRetainedAnswers(page)` next to the active log. Keep these alternatives
out of the review count and charts until the collection reports a replacement.

The owner reads `cursor`, `remaining` and `pending` together when it saves
a decision. The caller still gets that receipt if sync acknowledges the
decision before the reply arrives. Render live badges from the client
snapshot so a late receipt cannot put the decision back in the pending
count. For older owners without a receipt cursor, the client uses the
position at command start and lets the next local read reconcile the counts.

### Independent media transfers

An optional `adapter.media` implements the same one-page interface. It has a separate
request, cursor, retry timer and observable state. The client manages both connections
through `syncNow`, `setActive`, `disconnect` and `dispose`.

```js
import { createBlobSync } from "@orbit/sync-client";

const media = createBlobSync({ url, token, store: mediaJournal });
const disconnect = client.connect({ ...collectionAdapter, media });
const stop = client.media.subscribe(() => {
  const { pending, receiving, seedRemaining, offline } = client.media.getSnapshot();
  showTransferStatus(pending, receiving, seedRemaining ?? 0, offline);
});
```

Call `stop()` to detach the listener and `disconnect()` to stop both sessions.
Call `media.close()` when retiring the underlying store.

The [blob adapter](src/media/blobs.ts) takes a `BlobJournal`. Its `plan()`
returns a sealed outbox page or `{ installed: ["media:photo.jpg"] }` if it
just finished an interrupted install. The second result wakes subscribers
before any HTTP request. A disk watcher can call `media.wake()` to interrupt
an idle poll. A transfer already saving bytes completes normally. Call
`step(false)` directly to run a single exchange without a session.
The journal implements `status()` and `apply(cursor, packet)` as for any
other relay store. It can also implement `preview`, `seedChunk` and
`seedFailed` for early reads and resumable initial downloads. Provider
credentials stay on the [relay](../../apps/sync/README.md#optional-cloud-storage-for-encrypted-objects).

Orbit's [media adapter](../collection/src/native/orbit-media.ts) counts saved attachment jobs and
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

For a single rendered card, `useMediaRevision(html)` from `@orbit/study-sync/react` subscribes only to the image
and audio references on that face. The imperative equivalent is
`mediaView(client.media, mediaKeys(html))`, which exposes `subscribe` and `getSnapshot`.
Pass the installed `media:<filename>` keys in the local adapter's page to enable
this filtering. No media subscription starts an upload or waits for the network.
The host can use the scheduler's next notes to prioritize transfers independently
of React. See [review prefetch and privacy](../../apps/sync/README.md#attachment-sync).

When the reviewer needs both a file check and a subscription, use
`reviewMedia` from `@orbit/study-sync/react` to parse each visible side once.
Keep the sides separate so incomplete markup on one cannot hide the other.

```tsx
const faces = revealed ? [front, back] : [front];
const { names, keys } = reviewMedia(faces, visibleAudio);
const revision = useMediaRevision(keys);
const { ready, warning } = useReviewMediaAvailability(names, revision, check);
```

For a single face, `mediaKeys(html)` and `reviewMediaNames(html, audioFiles)`
are available from `@orbit/study-sync`.
Pass literal filenames from any extracted audio playlist. Include the question
after reveal, even if the back template hides it. The [shared hook](../study-sync/src/use-review-media.ts)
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

Import the hooks from `@orbit/sync-client/react` with React 19.2 or later.
React is an optional peer. Workers and other imperative callers can import
`@orbit/sync-client` without loading it.

Create one client per open profile outside any boundary that can suspend.
Keep that instance stable when replacing an adapter or resuming the app.
Passing another client to `SyncProvider` remounts its children. This clears
pending action indicators, open menus and component-local drafts before the
next profile renders. Save drafts before switching profiles. Place controls
that should survive a switch above the provider. The host still owns the
old client's lifetime and should dispose it when the profile closes.

A route may call `client.preload(options)` before rendering. If it doesn't,
`useSyncQuery(options, select)` starts the same local read on first render.
The client caches the promise by key, including when React retries a render.

```text
first read       -> use(ready) -> nearest Suspense boundary -> local snapshot
switch in Action -> old result remains visible             -> next snapshot
peer update      -> local commit -> useSyncExternalStore   -> fresh snapshot
```

Use `startTransition` when changing a query key to keep the previous view
during navigation. An error boundary handles a failed cold read. A refresh
failure leaves the previous data available through the same resource.
Status, connection retries and uploads never suspend a screen.
Mount one `SyncProvider` to manage the connection. Pass `active` to follow app foreground
state. The provider detaches on unmount and leaves client disposal to the host.

```jsx
import { Suspense } from "react";
import { SyncProvider, useLiveQuery, useSyncStatus } from "@orbit/sync-client/react";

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
local collection. For an active review, select `state.activeRevision ?? 0`
instead. An edit to a different note still invalidates the library and
publishes its keys. Orbit maps `reviewChanged` to `activeChanged` with `activeChangeKey`. A local owner can return `activeChanged: false` when the
queue, undo history and issued turn all survived the page. Omitting this hint
rechecks the review on every changed page. Upload acknowledgements can advance
the cursor without changing either revision.
The [iOS reviewer](../../apps/mobile/src/use-review-changes.ts) defers this check while
a grade is pending and preserves a valid turn's start time and revealed face.

See [mobile library reads](../../apps/mobile/src/use-library.ts) and
[review actions](../../apps/mobile/app/review.tsx).

## Testing the client

Run `pnpm --filter @orbit/sync-client run coverage` with Node 24. The sync
verification script requires 100% line, function and branch coverage for
the TypeScript client. The tests mount the public
React subpath in Strict Mode with React DOM and jsdom. Both are development
dependencies. The imperative entry point remains usable without React.

A cold query should render a Suspense fallback until its first local result.
Prefetching the same key before navigation should skip that fallback. After
a successful read, a failed refresh should preserve the last snapshot and
publish the error through `useQueryError`. See the [React tests](test/react.test.js)
for all three paths and the separate [browser fixture](../../apps/web/test/async-sync.tsx)
for navigation with React Compiler enabled and disabled.
