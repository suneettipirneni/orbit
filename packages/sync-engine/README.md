# Sync engine

This Rust library stores an ordered stream of encrypted operations in SQLite.
It knows operation IDs, resource versions and policy markers. An application
authenticates the caller, supplies the [rules](src/policy.rs) and opens one
[log](src/log.rs) per stream. Share clones of the handle between requests.

```text
caller                 application                  library
  |                 verify credentials                 |
  |                 decode wire encoding               |
  +---- proposal -----------+---- exchange ----------> |
  |                         |                    begin transaction
  |                         |                    check checkpoint
  |                         |                    reuse exact retry
  |                         |                    decide new claims
  |                         |                    append and commit
  |                         |                    wake subscribers
  +<--- bounded page -------+<--- ordered rows --------+
```

## Blob storage

[BlobStore](src/blob.rs) stores sealed chunks up to 8 MiB. Use
`BlobStore::cloud(url, options)` for S3, Google Cloud Storage or Azure,
or pass any Apache `object_store` implementation to `BlobStore::new`.
The host controls credentials and the bucket prefix. The writer calls
`put(bytes).await` and records the returned SHA-256 ID in its encrypted
manifest. A reader calls `get(&id).await` before authenticating and
decrypting that chunk. The same content produces the same storage key.
Keep ordering and conflict decisions in the log. Downloading one chunk
never advances that log's cursor.

The host declares [two kinds of resources](src/blob/resource.rs) next to
its record schema. A `blob` column simply describes a binary field inside
a record. Storage resources have their own lifecycle.

- `BlobFiles` describes a flat directory, its inventory and the minimum
  sealed size. `files.publish(root, &store)` verifies local digests and
  writes a checksummed inventory only after every upload is read back
  and verified by digest.
  `files.missing(root, &verified_ids)` identifies which objects a backup
  still needs without listing the bucket. Give each resource its own
  inventory. Later publications must include every previous ID.
- `BlobHistory` declares the log filename, offload threshold and preview
  budgets. Call `history.open(root)` to apply the host's byte limit to the
  entire encrypted preview, including offloaded chunks. Set `preview_bytes`
  to zero to disable lookahead. The protocol also caps previews at eight
  chunks of up to 128 KiB each. A file too large to preview still arrives
  through ordered replay. On a private packed copy, [Log::offload_media](src/log/blobs.rs)
  moves packets at or above the declared size to a `BlobStore`.

Open a [BlobSource](src/blob/source.rs) once at startup with
`BlobSource::from_env(root, "MY_BUCKET_URL")`. An unset variable selects
the local directory. A configured URL selects its provider and only that
provider's SDK settings. A failed cloud read never falls back to disk.
For a single object call `source.clone().read(files, id, timeout).await`.

For history, call `prepare_exchange` inside the grant check. Its result
can produce a local page immediately or require a bucket read.

```text
prepare_exchange -> into_local -> Ok(page)       -> return inline bytes
                               -> Err(pending)   -> release writer
                                                    resolve external bytes
                                                    recheck grant
                                                    return page
```

Call `source.resolve(&history, pending, timeout).await` outside the lock.
Use a Tokio runtime with timers enabled. Only the optional preview is
discarded when its budget expires. Recheck access after
awaiting storage. Call `Log::hydrate_media` on a frozen backup copy before
sealing it so that recovery works without the original store.

## Where to change behavior

- Add application markers in the consuming server. Existing markers are
  persistent protocol data. Changing their meaning can invalidate offline
  uploads or old history. See [Orbit's registry](../../apps/sync/src/policies.rs).
- Change a general comparison rule in [authority](src/authority.rs). A
  conditional write needs its original parents. An assignment or additive
  change can advance a stale head. A check-only operation depends on a
  head without advancing it. [Container guards](src/authority/containers.rs)
  prevent a removal from overlooking an intervening addition.
- Change atomicity, deduplication and cursor assignment in [append](src/log/append.rs).
  A conflict still gets a log position so devices can retain the alternative.
  Only accepted and rebased writes may advance resource versions.
- Change transfer mechanics in [fragments](src/fragments.rs), [page](src/log/page.rs)
  or [checkpoint](src/log/checkpoint.rs). These paths never need application rows.

The log can verify only declared dependencies. A client with the decryption
key must recompute the marker and claims before applying a decision. The
library uses the existing hex wire envelope, HTTP status codes for errors and
Tokio watch channels for notifications. It does not open a network listener.

Run `cargo test --locked --manifest-path packages/sync-engine/Cargo.toml` from
the repository root. Tests use synthetic markers independent of the consuming
server. Test the application's registration separately with
`cargo test --locked --manifest-path apps/sync/Cargo.toml`.

## Declare the records a device can sync

The application owns its schema. The core supplies a fluent API and validates
the declarations when the application calls `Schema::new`.

```rust
use sync_engine::schema::{integer, table, text, Schema};
use sync_engine::policy::{Policy, Rule, Rules};

const RULES: Rules = &[
    Rule::new("0123456789abcdef0123456789abcdef", 2, Policy::Conditional).named("EDIT"),
];
let lines = table("lines")
    .columns([integer("order_id"), integer("position"), text("label")])
    .primary_key(["order_id", "position"])
    .notify("orders");
let schema = Schema::new([lines], RULES)?;
```

The key is the leading part of the encoded row. Changing column order changes
the format of pending edits. Name binary columns with `blob` so devices know
which values require hex conversion. Use `notify` when a group of records
should refresh together or when a key contains private text.

```text
host declaration -> Schema::new -> Log::open_schema -> encrypted operation log
                         |
                         +-> bindings -> device projection + operation markers
                                      -> TypeScript notification topics
```

A single command can edit several tables. The server selects its conflict
rule by operation marker. Devices verify that decrypted edits qualify for
that rule. Registering a table does not migrate a physical database.

Orbit's [schema](../../apps/sync/src/schema.rs) is split by domain.
Run `cargo run --locked --manifest-path apps/sync/Cargo.toml --example bindings`
to update the checked-in bindings. Append `-- --check` to verify them without
writing files. The generated files ship with each client for offline use.

## Packing an offline copy

Call `Log::pack_snapshot(&mut connection)` with exclusive access to a disposable
copy of one log after verifying its backup seal. The host owns the source,
destination and publication step. Publish only after every log succeeds.
Discard the copy on error because SQLite reclaims space after committing the
table change. The return value is the last verified cursor, including zero
for an empty log.

The [storage code](src/log/packing.rs) checks the receipt chain and preserves
each packet ID, cursor and wire body. It keeps the full replay history.
Opening a log selects the matching writer automatically. Hosts need a
packed-aware engine for all subsequent writes, including after another restore.

## Keeping older cursors readable

A host can use `Log::archive_prefix` on an isolated, packed restore after
authenticating a confirmed snapshot. The [writer](src/log/archive/writer.rs)
moves older ciphertext into content-addressed files and retains the ID and
decision at each position. The host supplies the object directory and checks
the sealed backup. The engine checks the collection checkpoint, monotonic
boundary and required files. Keep all recovery objects with the database.

```text
                     retained prefix      active suffix
collection cursor    1   2   3   4    |   5   6   7
packet bytes         recovery files   |   SQLite
decisions and IDs    <--------- SQLite ------------>
```

Open a file-backed collection with `Log::open_schema_with_archive`.
For a caller-owned connection use `Log::attach_archive` before opening
or repacking, then close it after maintenance. The connection reads one
verified block at a time. The [pager](src/log/page.rs) and retry comparison
share the same view, so crossing the boundary cannot change a verdict or
make a retry with different bytes valid. Validate the frozen backup's
inventory with `Log::check_archive_inventory` before sealing it. See the
[host procedure](../../apps/sync/README.md#archive-older-collection-packets-during-restore).

## Recovery tests and coverage

Run `cargo test --locked --manifest-path packages/sync-engine/Cargo.toml` from
the repository root. The [recovery tests](tests/recovery.rs) simulate a relay
restart, a backup missing an acknowledged edit, conflicting uploads, and
failed SQLite writes. They use temporary databases and need no HTTP server.

Install `rustup component add llvm-tools-preview` once, then run
`bash packages/sync-engine/coverage.sh`. CI requires every line and function
reported by LLVM under `src` to execute. See `target/coverage/lines.txt` in
this package for per-line counts. The report lists region coverage separately.
A line with several conditions can run without exercising every outcome.
