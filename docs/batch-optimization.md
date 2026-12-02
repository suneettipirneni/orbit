# Batch FSRS optimization

## Scope

Optimize every saved preset using its saved search, review cutoff and relearning settings. Like Anki's `compute_all_params` in `rslib/src/deckconfig/update.rs`, batch fitting disables the health check and continues past individual preset failures. Orbit stages the results for review before saving successful changes.

## Implemented

- `optimizeAllPresets` runs through the serialized collection worker, with matching-job cancellation using the existing optimizer cancellation route.
- Each result identifies the preset, deck use count, eligible history count and optimized/unchanged/no-history/failed status.
- A collection-owner ticket retains the proposed parameters; clients do not send arbitrary weights to apply.
- `applyPresetBatch` checks the settings snapshot, preserves the selected deck's preset assignment and global options, and applies successful changes in one native update without rescheduling existing cards.
- Retry is idempotent while the saved result is current; stale settings require another optimization.
- Applying records the collection's last-optimization day in the same native transaction as the weights, including runs with no new weights. The shared dialog offers Save results for those runs. Closing without saving leaves the date unchanged.

## Verified

Native and worker tests cover FSRS enablement, no-history presets, a real 28-item fit, no writes during staging, unchanged due dates, preserved deck assignment, idempotent apply, undo/redo, reopening, stale settings, invalid tickets, cancellation and retry. Existing single-preset fitting and cancellation checks also pass. The FSRS section now offers Optimize all through shared field, dialog and table primitives. A packaged Electron test fits a preset with 28 eligible examples, shows the unused preset separately, applies the staged result and verifies saved weights after reopening. The results screen was visually inspected.

The focused native suites also verify distinct saved scopes (28 default eligible examples versus 30 with an explicit deck search), empty tag/cutoff scopes, an invalid search alongside successful fits, and preservation of failed and empty-history presets when applying. A long-step fixture compares batch output directly with native `ComputeFsrsParams` using all saved relearning steps, as upstream batch optimization does. Single-preset optimization retains its same-day step count. All eight focused tests passed on December 1, 2026.

## Date verification

The pinned native RPC has a default-false `record_fsrs_optimization` extension, documented in `packages/anki-core/patches/batch-optimization.md`. Nine focused tests pass, including date staging, empty-history date saves, idempotent retry, undo/redo and rollback after invalid-weight validation. As in upstream Anki, a failed native transaction clears undo history. Packaged Electron build 335.14.23 passed the dialog workflow and collection-reopen check for both changed weights and the optimization date.

These checks cover this batch workflow; they do not establish complete desktop parity.
