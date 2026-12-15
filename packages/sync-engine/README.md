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
