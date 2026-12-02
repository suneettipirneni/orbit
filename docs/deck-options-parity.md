# Deck options audit

The baseline is the pinned Anki 26.09.4 source under
`packages/anki-core/.cache/anki-26.09.4/ts/routes/deck-options`.
This audit compares editable settings with Orbit's contracts and form, rather
than treating the existence of a Deck options dialog as parity.

## Current verification

The preset inventory, unused-preset management, defaults/removal, scheduling
guidance and retention-workload sections below record the completed source and
native checks. Packaged deck options passed in the complete **336.22.56** Mac
manifest (`/tmp/orbit-mac-3362256.log`). Custom scheduling now supports isolated
DOM execution and explicitly approved HTTPS domains; see
[custom scheduling](custom-scheduling.md). Native focus switching has also been
checked; audible speech output remains a separate hardware check.

The inventory and further-check list immediately below are the historical
starting point, superseded by the later verification sections. Current release
gates are maintained in [the release checklist](v1-release-checklist.md).

## Historical setting inventory

| Upstream setting group                             | Orbit owner                                       | Status                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Learning/relearning steps and graduating intervals | `presets/settings-tabs.tsx`, preset contracts     | Exposed; existing native preset tests cover save/reopen                                                        |
| Review/lapse intervals, leeches, SM-2 multipliers  | Same form and `classic-multipliers.ts`            | Exposed; packaged multiplier checks exist                                                                      |
| New insertion order                                | `presetChoices.newCardInsertOrder`, Order section | Added in this slice; native invalid value, retry, undo/redo, reopen and sequential new-note positions verified |
| Gather, sort, review order and review mixing       | Order section                                     | Exposed; enum-by-enum scheduler behavior still needs a consolidated audit                                      |
| Bury new/review/interday siblings                  | Siblings section                                  | Exposed                                                                                                        |
| Autoplay and replay question audio                 | Audio section                                     | Native and packaged audio checks                                                                               |
| Timer and automatic advance                        | Timer section                                     | See `auto-advance.md` for real-focus limitation                                                                |
| Daily limits and parent-limit rules                | Deck limits form                                  | See `feature-parity.md`; native queue and packaged persistence checks                                          |
| Desired retention, deck override and reschedule    | FSRS section                                      | Exposed with saved preset operations                                                                           |
| Optimization, evaluation and simulator             | FSRS section                                      | Separate native and packaged suites                                                                            |
| Training search and ignore-before date             | Training history                                  | Exposed                                                                                                        |
| Historical retention                               | Training history, preset contract                 | Exposed and verified natively and in the packaged app; validates native 0.70–0.97 range                        |
| Manual FSRS parameter entry/reset                  | `presets/parameter-field.tsx`, preset contract    | Editable 17/19/21-value lists and reset; native validation, retry, undo/redo and reopen tests pass             |
| Easy Days                                          | Reviews section                                   | Native and packaged checks for both schedulers                                                                 |
| Custom scheduling                                  | Collection-wide editor                            | See `custom-scheduling.md`; DOM/network scripts remain unsupported                                             |

## Historical further checks

- Finish preset removal; factory-default restoration now has native and packaged coverage below.
- Compare every enum choice, defaults and numeric bounds against pinned source.
- Verify warning/help behavior where changing a setting has collection-wide or
  existing-card consequences.
- Keep native settings tests distinct from proof that the packaged UI exposes the
  setting and preserves it through save/reopen.

Add-on settings are explicitly outside V1. This inventory is not a completed
deck-options parity claim.

## Insertion-order verification

Packaged build **335.16.29** passed `packaged-deck-options.ts`, including the new
`preset-insertion-order.ts` check: change Sequential to Random, save, reopen,
restore Sequential, save and reopen again. The existing shared-preset, clone,
validation, assignment, restart and FSRS grading checks also passed. Logs:
`/tmp/orbit-insertion-order-ui.log`, `/tmp/orbit-insertion-order-native.log` and
`/tmp/orbit-insertion-order-check.log`. The native suite passed seven tests;
formatting, lint and workspace types passed.

## Historical retention

Build **335.16.39** passed the packaged change/save/reopen/restore flow for 87.5%.
The native test covers invalid input, both boundaries, retry, undo/redo and reopen.
Upstream's Svelte input advertises 50–100%, but its Rust normalizer in
`rslib/src/deckconfig/mod.rs` resets values outside 70–97% to 90%. Orbit validates
the actual persisted range so saving cannot silently replace the user's value.
This estimate applies to missing earlier review history, not desired retention.

## Manual parameters

The Model parameters disclosure uses shared Accordion, Field, Textarea and
Button components. Values start read-only with an explicit Edit parameters
action. Users can paste 17, 19 or 21 finite values, or choose Use default
parameters. The native core validates the parameter set before persisting it.
An empty list also clears older-version parameter arrays in the native update.
Unsaved manual edits disable optimization/evaluation; staged optimizer results
must be saved before manual editing. The contract rejects simultaneous manual
and optimized parameter updates.

`native-manual-parameters.test.ts` verifies invalid lengths/non-finite/overflow
values, all three accepted lengths, idempotent retry, Undo/Redo, reopening and
reset. Packaged verification is tracked by `preset-parameters.ts`, included in
`packaged-deck-options.ts`.

Packaged build **335.16.56** passed the full deck-options suite, including
manual edit lock, invalid input, save/reopen of a 21-value set, reset/reopen,
and disabled optimization while manual changes are unsaved. Existing shared
scope, cloning, assignment, restart and graded FSRS memory-state checks also
passed. Evidence: `/tmp/orbit-parameters-ui.log`,
`/tmp/orbit-parameters-package.log` and `/tmp/orbit-parameters-check.log`.

## Restore factory defaults

Build **335.17.15** adds Restore preset defaults for the assigned preset, with a
stock AlertDialog confirmation describing its shared-deck scope. Unsaved edits
must first be saved or discarded. The operation resets the complete native preset
configuration, including preset daily limits and all FSRS parameter versions,
while preserving its name/ID, deck-specific overrides and collection-wide flags.
Review due dates are unchanged. Native collection Undo/Redo remains available.

`native-preset-reset.test.ts` verifies default values, shared identity, override
and scheduler preservation, unchanged review schedules, invalid combinations,
retry, undo/redo and reopen. `preset-reset.ts`, part of the packaged deck-options
suite, verifies disabled reset with unsaved edits, cancellation, confirmation,
save/reopen and restored learning steps. The full packaged deck-options suite
passed at `/tmp/orbit-reset-ui.log`; formatting/lint/types passed at
`/tmp/orbit-reset-check.log`. Preset removal remains open.

## Preset removal verification in progress

Removal now uses the native undoable UpdateDeckConfigs transaction with an explicit
replacement preset. Default is protected; the confirmation shows affected-deck
count and rejects stale preset settings or changed assignment membership.
`native-preset-removal.test.ts` passes shared reassignment, distinct deck-limit and
retention preservation, stale replacement/membership rejection, retry, Undo/Redo
and reopen assertions. The reproducible native patch in
`prepare-preset-removal.ts` prevents reassignment from copying the initiating
deck's individual limits into other affected decks.

`preset-removal.ts` is included in the packaged deck-options audit for default
protection, cancellation, confirmation and reopening. Its new packaged run is
pending; native results alone do not close this release gate.

Packaged verification passed on **335.17.22** (exit 0,
`/tmp/orbit-remove-ui.log`), including removal cancellation/confirmation and
reopening, followed by the full deck-options regression. The initial audit's
Escape dismissal closed its parent before the next helper; the audit now chooses
the current Default option and waits for the listbox to close explicitly.
Workspace formatting/lint/types passed at `/tmp/orbit-remove-check-final.log`.

## Consolidated enum/default/boundary audit

Compared `choices.ts`, `NewOptions.svelte`, `LapseOptions.svelte`,
`AdvancedOptions.svelte`, `TimerOptions.svelte`, `AutoAdvance.svelte`, and the
SpinBox row defaults in the pinned source with the contracts and Setting control.
All 41 enum values across the nine exposed choice fields are represented. Review
order labels switch ease to inverse difficulty under FSRS; retrievability choices
are hidden in SM-2 except when preserving an already-saved value.

`native-preset-inventory.test.ts` saves and reads back every exposed enum and both
endpoints of every numeric, multiplier and automatic-advance duration range. It
checks that native defaults fit the controls and that invalid values are rejected
without changing saved settings. The test passes. This verifies option storage
and validation; it does not claim separate scheduling-order behavior fixtures for
every enum.

Two upstream form/native differences are intentional: graduating intervals are
validated from 1 rather than accepting the form's 0 that native normalization
replaces; historical retention uses the native 70–97% range rather than the
upstream form's wider 50–100%. Form maximums remain 9999 for graduation/lapse,
7200 seconds for recorded answer time, and 36500 for maximum review interval.
Native loading can preserve imported values outside a narrower form range until
the user edits them. Defaults come directly from the pinned native collection,
including factory restoration, rather than a second frontend default table.

## Unused preset management

Selecting a preset used by zero decks now offers `Use for this deck` and
`Edit preset only`. The latter edits or renames the selected preset without
assigning it, and enables defaults restoration and removal. The removal dialog
has no replacement selector because no decks need reassignment. Collection-wide
FSRS toggles, deck overrides, subdeck application and copying are unavailable in
this mode, so a preset-only save cannot accidentally modify those scopes.

The native save uses one `UpdateDeckConfigs` operation, placing the unchanged
assigned preset last to preserve the current deck's assignment. Preset-only
requests are rejected if the target acquires a deck or the assigned preset
changes after loading. Retry checks include the edited preset's saved version
(or confirmed absence after removal), not only the unchanged assigned preset.

`native-unused-preset.test.ts` passes settings/rename, defaults, removal, retry,
Undo/Redo, stale assignment, invalid scope and reopen checks. Nine related native
preset tests passed in `/tmp/orbit-unused-preset-native.log`; workspace checks
passed in `/tmp/orbit-unused-preset-check.log`. The new packaged UI helper is
included in the deck-options manifest; its rebuilt-app result is pending.

Packaged verification passed on **336.15.53** with exit 0 in
`/tmp/orbit-unused-preset-ui-final.log`: unused-preset edit/rename/defaults/removal
and cancellation preserved assignment, followed by the full existing deck-options
suite including restart and graded FSRS memory state. The test explicitly selects
Default to dismiss its final preset list before handing off to the next helper.
Workspace formatting/lint/types passed in `/tmp/orbit-unused-preset-final-check.log`.
This closes unused-preset management, not the separate warning/consequence audit.

## Scheduling guidance audit (December 2)

Compared the pinned 26.09.4 deck-options `NewOptions.svelte`,
`LapseOptions.svelte`, `AdvancedOptions.svelte`, `TimerOptions.svelte`,
`EasyDays.svelte`, `DailyLimits.svelte` and `FsrsOptions.svelte` with Orbit.
The following previously missing conditional descriptions are now attached to
controls with `aria-describedby`, rather than blocking valid settings:

| Control                      | Condition                                            |
| ---------------------------- | ---------------------------------------------------- |
| Learning/relearning steps    | Last step is at least one day with FSRS enabled      |
| Graduating interval          | Shorter than the final learning step under SM-2      |
| Easy interval                | Shorter than the graduating interval under SM-2      |
| Minimum lapse interval       | Shorter than the final relearning step under SM-2    |
| Maximum review interval      | Below 180 days                                       |
| Maximum recorded answer time | Above 600 seconds                                    |
| New card insertion order     | Random; recommend gather-order randomization instead |

Invalid drafts suppress dependent advice until their fields are valid. Easy Days
now qualifies its unchanged-due-date explanation: enabling FSRS rescheduling can
change existing schedules. Its existing no-Normal-day guidance remains present.

The remaining warning audit is now concrete: daily limits should explain the
10-times-new-card review-load heuristic (capped at 9999), and FSRS should expose
its retention workload estimate, low/high retention guidance and the reminder
when more than 30 days have passed since optimization. Existing rescheduling,
manual-parameter and shared/global scope explanations do not replace those.
These remain V1 work; the warning gate is not closed by this pass.

Packaged deck-options checks passed on **336.15.56**, exit 0, in
`/tmp/orbit-preset-advice-ui.log`. The new helper verifies live threshold changes,
field-description association, invalid-draft suppression and non-blocking advice,
then runs the existing unused/shared preset, restart and graded-FSRS checks.
Workspace format/lint/type checks passed in `/tmp/orbit-preset-advice-check.log`.

## Review-load and retention guidance

Daily limits now show the pinned planner heuristic when a valid review limit is
below `min(9999, new cards × 10)`. Blank overrides inherit their parent scope;
identical scope warnings are combined. This is explicitly a rough planning
estimate, not a promised daily workload. The explanation is connected to the
inputs through `aria-describedby`.

Retention fields warn below 80% (long intervals) and above 95% (short intervals
and workload), suppressing advice for invalid or blank inherited values. The
optimizer displays the over-30-day reminder from native
`daysSinceLastFsrsOptimize`, surfaced as `daysSinceOptimization` in the contract.
`native-optimization-age.test.ts` verifies native study-day ages 31, 30 and 1,
and zero when no optimization is recorded.

The separate retention-change workload ratio remains open. The pinned native
`GetRetentionWorkload` method returns costs for each integer retention from 70
through 99, using the selected preset's parameters, card memory states and review
history. That API, rather than the daily-limit heuristic, is the appropriate
source for the remaining comparison.

Packaged deck-options and daily-limit policy checks both passed serially on
**336.16.0**, exit 0, in `/tmp/orbit-workload-guidance-ui.log`. Added assertions
cover retention thresholds at 79/80 and 95/96, daily-load advice at 299/300 reviews
for 30 new cards, and input-description association. Existing save, cancel,
shared scope, restart and graded FSRS checks also passed. Workspace checks passed
in `/tmp/orbit-workload-guidance-final-check.log`.

## Native retention workload comparison

`presetRetentionWorkload` now computes Anki's `GetRetentionWorkload` costs for
70–99% from the assigned preset's non-suspended cards. The request accepts saved
parameters, a validated manual draft, or a valid staged optimization ticket.
It shares the existing exclusive background-job and cancellation path. Stale
preset tickets and conflicting parameter sources are rejected.

The UI offers Estimate workload in FSRS settings. It shows the model's ratio
against the originally loaded effective retention, with deck overrides taking
precedence. Both targets round to integer percentages as in the native table;
the displayed percentages make that rounding explicit. Changing retention reuses
the table; changing parameters invalidates the displayed result. Both sides use
the same current parameters, so this is not presented as an estimate of the
impact of changing parameters. Empty/nonpositive cost results are unavailable,
not a fabricated zero-cost estimate.

`native-retention-workload.test.ts` verifies 30 positive costs, a higher cost at
99% than 90%, equivalent saved/draft parameters, unchanged collection tables,
pre-start and in-flight cancellation, suspended-only unavailability and stale
preset rejection. The API test verifies malformed jobs/parameters and mutually
exclusive draft/staged sources are rejected before dispatch. Both pass.
Workspace format/lint/type checks pass at
`/tmp/orbit-retention-workload-final-check.log`. Packaged UI verification is
running on 336.16.6; this checkpoint does not claim that result yet.

Packaged verification passed on **336.16.6**, exit 0, in
`/tmp/orbit-retention-workload-ui.log`. The helper verifies the ratio at 95%
against 90%, exactly 1.00× at the unchanged target, and deck override precedence
at 88%, followed by the existing complete deck-options regression. This closes
the previously enumerated preset-management and warning/consequence items.
Final app-wide visual review and the full release manifest remain separate gates.
