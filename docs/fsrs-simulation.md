# FSRS simulation implementation

The native adapter and authenticated workspace API are implemented and tested. `simulateDeckPreset` uses a deck-options ticket and the assigned preset, validates forecast inputs, and shares worker job ownership/cancellation with optimization and evaluation. The shared-library Study simulator dialog is available in Deck options → FSRS after saving preset changes. It displays assumptions alongside daily cards, time and retained-knowledge charts. Changing inputs marks the displayed forecast stale until rerun.

The adapter uses the saved preset's FSRS parameters, review order, maximum interval, easy days, leech action, historical retention and learning/relearning step counts. Callers supply the horizon, additional cards, daily limits, desired retention and whether to include existing deck cards. `additionalCards` means cards beyond those already in the searched collection, matching the native simulator's semantics.

Each forecast runs in a temporary SQLite snapshot because native simulation may populate missing memory states. The snapshot is closed and removed on success, error or cancellation. The original collection stays open. The scoped tests compare cards, notes, review history, deck configuration, decks and collection settings before and after forecasts. They also check cleanup after a native empty-simulation error, zero daily limits and pre-cancelled requests.

Results contain daily review counts, new-card counts, time costs and estimated retained knowledge. These are model estimates, not scheduled-card guarantees. In-flight cancellation latency still needs measurement before a UI promise is made.

Worker tests verify cancellation, successful retry, stale preset rejection and recovery with a fresh ticket. The HTTP boundary test verifies invalid requests never reach the collection dispatcher.

Packaged Electron verification covers empty-deck error recovery, required/range validation, all three chart views, changed-assumption feedback, repeat forecasts, returning to unchanged deck options and a collection readback. Evidence: `design/evidence/fsrs-simulation/simulator.png`. The current interface uses saved parameters and explicit daily limits; staged parameter comparisons remain separate parity work.

## Retention and workload estimation

**Estimate retention** uses the same scenario and snapshot as forecasting, through the authenticated `estimatePresetRetention` route. It returns Anki's bounded 70–95% target as a percentage with two decimal places. The f32 boundary conversion tolerates representational rounding without accepting out-of-range results.

An estimate does not apply itself. **Use in forecast** copies it only to the simulator's desired-retention field. Changes to horizon, card count, limits or existing-card inclusion invalidate the estimate until its assumptions match again or it is recalculated. Enter in an assumptions field continues to run the primary forecast, rather than unexpectedly starting estimation. Both jobs share cancellation and exclusive worker ownership.

The pinned fsrs-rs 6.6.2 optimizer had a supplied-card candidate bug: its objective stayed flat when Anki supplied the full card list. Orbit applies a narrow, checksum-pinned source correction documented in [the native patch note](../packages/anki-core/patches/fsrs-retention.md). The search, objective, samples and cancellation remain upstream. A regression compares the chosen target with actual native candidate forecasts; the former 93.67% result fails that check.

Native tests verify source-table preservation, cleanup, validation, cancellation, worker reuse and stale preset rejection. API tests reject malformed estimates before dispatch. Packaged UI checks verify range, explicit application, invalidation, forecast keyboard submission and unchanged saved retention after reopening the database. Evidence: [retention estimate](../design/evidence/fsrs-simulation/retention-estimate.png).

Final verification: four native simulation/estimation tests and both HTTP-boundary tests passed. Formatting, lint and all eight type checks passed. The full eight-task workspace test suite passed against the corrected FSRS binary. Packaged simulator and deck-options checks passed in build **335.11.59**, including a saved-retention readback of 90% after applying an estimate to the forecast. The Mac bundle includes the patched dependency's license. The `/Applications` copy was not replaced.
