# Deck package assets

The two `empty-deck-*.anki2.gz` seeds were generated with Anki 26.09.4. Each comes from a new local test collection exported with the Anki deck package API, an empty result set, no media and the matching legacy flag. The schema 18 seed also has the unreferenced stock field and template rows removed. Both use SQLite's DELETE journal mode and VACUUM. Each seed contains the default deck and preset. Every export assigns the source creation stamp and fresh modification stamps. [Anki deck package export](https://github.com/ankitects/anki/blob/26.09.4/rslib/src/import_export/package/apkg/export.rs)

Regenerate the seeds on macOS after building the native packages:

```sh
node packages/anki-renderer/native/generate-deck-seeds.ts /tmp/orbit-deck-seeds
```

The destination must not already contain these files. The TypeScript generator
uses the pinned native Anki API directly, extracts each export, removes orphaned
metadata, and verifies the schema version, empty note/card/review tables and
SQLite integrity. It does not require Python or modify the shipped assets.
The December 2 run reproduced every shipped table, index and trigger definition
for schemas 11 and 18. Collection timestamps are generated afresh, so this is
structural reproduction rather than a claim of byte-identical SQLite files.

`unicase-fold.txt.gz` stores the case-folding output of unicase 2.6.0, the version pinned in Anki 26.09.4. Each UTF-8 line begins with one scalar followed by its folded scalar sequence. The generator enumerated all Unicode scalars and retained those whose folding changed the original scalar. SQLite uses this table to order case-insensitive name indexes just as Anki does. The table is distributed under the accompanying MIT license. [unicase 2.6.0](https://crates.io/crates/unicase/2.6.0) · [Anki dependency lock](https://github.com/ankitects/anki/blob/26.09.4/Cargo.lock)

Reproduce the fold table using the checked-in Rust generator and Cargo lockfile:

```sh
node packages/anki-renderer/native/verify-unicase-table.ts
```

Add `--offline` when the pinned Cargo dependencies are cached. The verifier uses
unicase's public hashing implementation to obtain each scalar's folded UTF-8
sequence and compares all output bytes against the decompressed shipped asset.
It does not modify the asset. The December 2 verification compared all 1,112,064
Unicode scalar values and matched 9,971 output bytes, SHA-256
`739621ce7084f1a090111b023b698cf0bc7af5cd62f97df08d537ec7a90d24ef`.
To regenerate the text for inspection, run `cargo run --locked --quiet
--manifest-path packages/anki-renderer/native/unicase-table/Cargo.toml > folds.txt`.
