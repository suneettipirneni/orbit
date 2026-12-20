# Deck package assets

The two `empty-deck-*.anki2.gz` seeds were generated with Anki 26.09.4. Each comes from a new local test collection exported with the Anki deck package API, an empty result set, no media and the matching legacy flag. The schema 18 seed also has the unreferenced stock field and template rows removed. Both use SQLite's DELETE journal mode and VACUUM. Each seed contains the default deck and preset. Every export assigns the source creation stamp and fresh modification stamps. [Anki deck package export](https://github.com/ankitects/anki/blob/26.09.4/rslib/src/import_export/package/apkg/export.rs)

Regenerate the seeds on macOS after building the native packages:

```sh
node packages/anki.js/scripts/generate-deck-seeds.ts /tmp/orbit-deck-seeds
```

The destination must not already contain these files. The TypeScript generator
uses the pinned native Anki API directly, extracts each export, removes orphaned
metadata, and verifies the schema version, empty note/card/review tables and
SQLite integrity. It does not require Python or modify the shipped assets.
The December 2 run reproduced every shipped table, index and trigger definition
for schemas 11 and 18. Collection timestamps are generated afresh, so this is
structural reproduction rather than a claim of byte-identical SQLite files.

See [UniCase](../../../../anki-core/unicase/README.md) for the SQLite extension and case-fold table.
