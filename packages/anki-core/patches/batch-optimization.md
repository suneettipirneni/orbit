# Staged batch optimization date

`tools/anki-build/prepare-batch-optimization.ts` extends the pinned Anki 26.09.4
`UpdateDeckConfigsRequest` with `record_fsrs_optimization` (field 12, false by
default). Its Rust request conversion forwards the flag. When enabled with FSRS,
the existing deck-config transaction records `LastFsrsOptimize` using the
collection's scheduling day before validating and saving staged weights.

This lets Orbit fit asynchronously, review results, then atomically save the
weights and optimization date without fitting again during Apply. Existing
requests retain their original behavior. Source anchors fail closed if the
pinned upstream changes; preparation is idempotent and runs before Cargo builds.

Collection tests verify empty-history date saves, idempotent retry, undo/redo,
and rollback of both date and parameters after invalid-weight validation.
As in upstream Anki, a failed transaction clears undo history.
