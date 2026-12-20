# FSRS 6.6.2 supplied-card retention candidates

Orbit pins Anki 26.09.4 and fsrs-rs 6.6.2. Anki's `compute_optimal_retention` converts the full scenario (including additional new cards) to explicit FSRS cards, then calls `optimal_retention` with `Some(cards)`.

In this pinned fsrs-rs version, `sample()` passes a candidate retention to `simulate()`, but clones the supplied cards unchanged. `simulate_inner()` preserves each supplied card's `desired_retention`; its candidate argument is only used for cards generated inside the simulator. Because Anki already supplies all cards, candidate retention does not affect their scheduling and the optimizer searches a flat objective.

Observed before correction: a 365-day scenario with 200 new cards, 10/day and 200 reviews/day returned 93.67%. A forecast at that target cost about 315 seconds per retained card; the same scenario at 70% cost about 156. This was reproduced against the pinned native binary, not inferred solely from code.

`tools/anki-build/prepare-fsrs.ts` downloads the exact crate archive, checks its Cargo SHA-256, and patches only the optimizer's `sample()` path. Each cloned supplied card receives the current candidate retention before simulation. Ordinary simulations still retain their supplied per-card targets. The Brent search, seeds, sample counts, progress/cancellation and objective function remain upstream code.

The generated patched source lives under `.cache/fsrs-6.6.2`; Cargo uses a local `[patch.crates-io]` entry. Builds are locked and the preparation fails if its single expected source fragment changes. The FSRS license is included in the runtime distribution.

Regression coverage in `packages/collection/test/native-fsrs-simulation.test.ts` compares the estimate's workload with a coarse set of actual native forecasts, allowing sampling variation while rejecting the former flat-objective output. Additional tests cover live-collection preservation, input validation, cancellation, worker recovery and stale presets.
