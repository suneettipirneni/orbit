# Orbit V1 release checklist

Updated December 2, 2026. V1 verification is complete; authorized GitHub delivery is the final step.

## Scope

Local Electron desktop replacement for Anki: collection integrity, scheduling,
review, note/template editing, browser, statistics, import/export, recovery,
preferences, native menus and Mac packaging. No Python or Qt runtime is allowed
in the distributed app. Add-ons, AnkiWeb integration and mobile are V2 and excluded.

## Current evidence

- Main Mac artifact: **336.23.4**, including active-profile management, deferred profile
  switching and unsaved-work shutdown guards in addition to the visual corrections.
- All 49 then-current Mac commands passed uninterrupted on 336.22.56 in
  `/tmp/orbit-mac-3362256.log`. Active-profile management, profile switching and
  creation/removal pass on 336.23.4. Its complete 50-command run passed in
  `/tmp/orbit-mac-336234.log`. The subsequently retained real-relaunch command
  passed separately on the same build in `/tmp/orbit-profile-relaunch-final.log`.
  Together these cover all 51 current manifest commands; this is not a claim of
  one uninterrupted 51-command run.
- All 46 Mac manifest commands passed in one uninterrupted run on 336.18.54,
  with exit 0 in `/tmp/orbit-release-3361854-full.log`. The later stock-size toolbar
  correction passed the expanded packaged-controls check on 336.19.3 in
  `/tmp/orbit-catalog-controls.log`, including visual inspection of both captures.
- The new review-content command (now the 47th Mac manifest command) passed all
  nine content cases on 336.19.8. Renderer browser regression and all eight type
  checks also passed. See [visual review](visual-release-review.md) for exact scope.
- The import fix passed API and packaged assertions. Formatting, lint and all
  eight workspace type checks passed in `/tmp/orbit-source-final-check.log`.
- All eight workspace test tasks passed before the isolated import-target change.
  The affected API test passed afterward; existing import behavior was preserved.
- The independent source-only checkout rebuilt Rust and frontend with zero Turbo
  cache hits, produced build 336.18.54 and passed packaged collection review/reopen
  plus runtime/notice assertions. See [source build](source-build.md).
- The requested 21-screen offline gallery captures 336.18.34. Its import screen
  predates the Default-deck-label fix; the corrected capture is recorded below.
- The source-only inventory is staged. The authorized public repository
  `suneettipirneni/orbit` and its main branch were verified again immediately
  before publication. The user confirmed audible read-aloud output on December 2.

The final tests exited cleanly. Process inspection after the full suite and real
relaunch check found no running Orbit processes. See [visual review](visual-release-review.md).

The staged inventory contains 1,479 files, about 5.3 MB, with no symlinks, files
over 5 MB, sensitive-path matches or credential-pattern matches. These scans are
limited checks, not a guarantee that every secret format is detectable. Git's
whitespace check reports only preserved upstream license EOF whitespace,
intentional TSV empty trailing fields and two historical oracle EOF blank lines.
The remaining source passes that check. Build products and local galleries are
excluded; the README points to the included visual review.

## Open release gates

| Gate            | Remaining work                                                                 | Required evidence                                                                                                  |
| --------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| GitHub delivery | Publish the source-only release to authorized main after the remaining checks. | Recheck live remote head, audit staged files, force-push with an explicit lease and verify remote commit/contents. |

Source reconstruction and runtime dependency/notice inventories have been checked;
this records technical distribution evidence, not a legal certification. Generated
source tools reproduce the Unicode table and both export schemas. Full AGPL and
Apache texts and native/npm notices ship in the app. See [release handoff](release-handoff.md)
for provenance limits and [source build](source-build.md) for reproducible inputs.

## Delivery authorization

The user authorized replacing `suneettipirneni/orbit` main with this code after V1
is complete. No publication has occurred. Verify local repository state and the
remote head before delivery rather than relying on earlier observations.

## Latest regression results

The December 2 workspace suite completed with exit 0: all eight package tasks
passed in `/tmp/orbit-dec2-workspace-tests.log` (1m19.259s), including 104 native
collection tests and the editor/statistics/filtered-deck browser audits. A new
branch-move API validation test also passed separately after that run started.

The Mac run on 336.15.39 stopped at a timing assertion: Manage Tags was queried
immediately after switching modes, before the native menu availability update.
The test now waits up to five seconds for that actual state. Every packaged
manifest check was rerun serially on the same build, without rebuilding,
in `/tmp/orbit-dec2-packaged-3361539.log`. All 40 commands passed with exit 0.
The later difflib provenance metadata change does not alter runtime code and
is not included in that tested bundle; its updated evidence must ship with the
final release.

Unused-preset edit, rename, factory defaults and removal passed native checks
and the full packaged deck-options suite on **336.15.53**. Scope controls preserve
the current deck assignment. See `deck-options-parity.md`. The earlier full Mac
manifest result remains evidence for 336.15.39; it is not a full-manifest claim
for this newer build.

Preset management and the tracked scheduling-guidance audit are complete through
**336.16.6**: unused-preset management, conditional advice, native optimization
age, retention thresholds, daily-load heuristics and the native retention workload
comparison. Focused native/API tests and the packaged deck-options suite pass;
see `deck-options-parity.md`. Final visual and complete release-manifest gates
still apply to the delivered build.

Custom scheduling preparation (December 2): the execution program is now shared
between the isolated QuickJS runner and browser compatibility tests. The pinned
FSRS 6.1.1 fixture with DOM diagnostics enabled renders against real Chromium DOM,
replaces its prior status element on repeated execution, preserves card content,
and produces the same scheduling states as QuickJS. All nine focused scheduling
tests pass. This does **not** close the custom-scheduling gate: production review
queue/frame integration, state validation and network behavior remain outstanding.

The native scheduler now supports a pending browser-transform turn and a separate
acceptance step. Pending turns cannot be graded; returned states must decode
through the native scheduler before acceptance. Stale turns, note edits, missing
states and replayed results are rejected. Eight native custom-study tests pass,
including persisted custom intervals/data and mutation isolation after acceptance.
All eight workspace type-check tasks pass. The desktop still uses the Node path;
connecting its isolated card frame and review session to this protocol remains open.

The React card renderer now accepts an optional scheduling request and returns
results/errors over its existing private MessageChannel. Execution uses the real
opaque-origin card document, respects its CSP (no unsafe-eval), caches one result
per turn, and discards callbacks after the render revision changes. The real-frame
Chromium regression passes, including DOM access and prevention of repeat rule
execution, alongside existing MathJax/media/typing/hint/occlusion checks. Renderer
type checking and scoped lint pass. Desktop review has not enabled this optional
path yet; failure recovery and end-to-end session integration remain required.

Desktop integration is now wired: review requests browser scheduling, waits for
frame results, submits them through a session-scoped API and displays only accepted
intervals. Errors and an asynchronous timeout keep grading disabled. All eight
workspace type-check tasks and eight native custom-study tests pass; scoped lint
passes. Mac build **336.16.51** completed. Its first packaged test timed out during
Electron debugger attachment before UI assertions and left no test processes.
The integration is therefore not yet a packaged-pass claim; a retry is in progress
(`/tmp/orbit-browser-scheduling-packaged-retry.log`).

The startup failure was traced to an omitted runtime directory, not debugger
instability: packaging copied `anki-renderer/src/node` but omitted the newly shared
`src/scheduling` module. The copy list is fixed and packaged-collection asserts the
shared program and frame scheduling script are present. Corrected Mac build
**336.18.14** passes packaged-collection and custom-scheduling: the rule reads the
actual card DOM, inserts visible status text, shows a 12-day interval, then saves
that interval and matching custom data. Logs:
`/tmp/orbit-browser-scheduling-package-collection.log` and
`/tmp/orbit-browser-scheduling-packaged-fixed.log`. The final process scan found no
matching test/app processes. Browser scheduling failure recovery and network
compatibility remain open; this is not a full-manifest release sign-off.

Packaged scheduling recovery now passes on **336.18.14** for both a thrown rule
error and a never-settling promise. Each case shows an error, disables Show answer
and keyboard reveal, allows closing review and correcting rules through Settings,
then grades the corrected 14-day result. Reopening confirms exactly one review was
recorded, so the failed attempts wrote no grades. Evidence:
`/tmp/orbit-scheduling-recovery-fixed.log`. The check is included in `test:mac`;
desktop type checks and scoped lint pass, and no matching app/test processes remain.
This does not cover synchronous infinite-loop recovery or external network scripts.

Pinned FSRS4Anki 6.1.1 with `display_memory_state = true` passes in packaged build
**336.18.14**, including the visible status element, displayed-to-persisted interval
and saved stability/difficulty/version data. The `--fsrs` case is now included in
the Mac manifest. Its interval assertion uses the displayed value because FSRS
fuzzing can vary with the native card seed.

Network policy requires a user decision. Automatic approval review rejected
broadening card `connect-src` to arbitrary HTTPS because collection-provided scripts
could transmit card content. The proposed CSP/desktop changes were reverted;
existing exact-origin support and offline desktop policy remain unchanged. An async
question offers explicit domains, arbitrary HTTPS, or offline. Do not enable the
rejected policy or treat elapsed time as approval.

Post-integration workspace verification passes on December 2: `pnpm check`
(format, lint and all eight type-check tasks) and `pnpm test` (all eight package
tasks, including 107 collection tests plus editor/statistics/filtered-deck audits).
Logs: `/tmp/orbit-dec2-scheduling-workspace-check.log` and
`/tmp/orbit-dec2-scheduling-workspace-test.log` (1m15.962s). The expanded Mac manifest
is running serially on **336.18.14** in `/tmp/orbit-mac-3361814-expanded.log`;
its final outcome has not yet been established. README references to the removed
sidebar filter and obsolete Open in Anki editor action were corrected.

Source reproducibility audit: added the missing Unicode fold-table generator with
a pinned Cargo lockfile and a non-mutating verifier. It enumerates all 1,112,064
Unicode scalar values through unicase 2.6.0's public Hash implementation. The
9,971 generated bytes exactly match the shipped decompressed asset (SHA-256
`739621ce7084f1a090111b023b698cf0bc7af5cd62f97df08d537ec7a90d24ef`).
Reproduce with `node packages/anki-renderer/native/verify-unicase-table.ts --offline`
when Cargo dependencies are cached. Renderer types and scoped lint pass. This
adds source tooling only; the running Mac regression bundle remains unchanged.

The user selected **explicitly approved domains** for card-script networking.
A profile-local approval store is implemented outside the collection; empty means
o remote access, and imports cannot grant domains. Two focused tests pass for
persistence, canonical exact domains, stale/profile guards, revocation and rejection
of schemes, paths, credentials, wildcards, ports and local addresses. Preferences
UI, live frame enforcement/revocation and end-to-end tests remain to implement.
No network boundary has changed yet. This supersedes the pending-policy question.

### Explicit domain approvals — December 2

Implemented the user's approved-domains-only decision. Profiles start offline; Preferences → Collection → Card network access stores exact HTTPS domain approvals outside the collection. Imported decks cannot carry approvals. Card CSP grants these origins connection access only, and Electron checks current approvals for each HTTPS request so removal applies to already-open frames. Unavailable policy fails closed.

Validation: four focused policy/CSP tests passed; workspace formatting, lint and all eight type checks passed. Mac build **336.18.32** passed the packaged Preferences flow (offline default, wildcard validation, save, reopen, revoke). These tests send no external requests. The prior full packaged manifest passed on **336.18.14**; it has not yet been repeated in full on 336.18.32. Remaining V1 release gates above are still open.

### Release candidate 336.18.34 — December 2

The library Available only toggle now uses the stock 36px size to align with its
InputGroup search field. The browser-toolbar regression also checks this library
alignment and records `/tmp/orbit-library-toolbar-aligned.png`.

Packaged synchronous-loop recovery passed on 336.18.32: a `while (true) {}` rule
reached the review timeout, could not be graded, and could be corrected through
Preferences after closing review. The corrected session recorded exactly one
review. This case is included in the final Mac manifest.

Build 336.18.34 passed the end-to-end card network test using Electron-local HTTPS
responses: an approved rule response supplied the displayed 19-day interval,
an unapproved domain was blocked, and removing the approval blocked the next
request from the same open card. No external requests were sent. Evidence:
`/tmp/orbit-network-runtime.log`. This test is included in the manifest; its
standalone run supplements the already-started serial manifest.

Workspace `pnpm test` passed all eight tasks (1m35.815s) in
`/tmp/orbit-release-workspace-tests.log`. Formatting, lint and all eight type
checks passed in `/tmp/orbit-release-check.log`. The full packaged run is still
in progress at `/tmp/orbit-release-3361834.log`; do not infer its completion.
Fresh note-writing and wide statistics captures were visually inspected from
`orbit-authoring-yQNDUn` and `orbit-statistics-QlVhMr`: aligned field controls,
consistent small labels, unclipped titles/legends, and legible table baselines.
This is partial visual evidence, not the whole-app visual sign-off.

The 336.18.34 serial run passed through redesigned-workspace, then stopped at
browser-toggles because a subsequent native flag action was issued after SQLite
committed but before the renderer's mutation response completed. The test now
waits for both the renderer command and native menu to be enabled; it does not
retry mutation actions. The corrected complete toggle check passed in
`/tmp/orbit-toggle-bridge-3361834.log`. Remaining commands resume serially from
browser-action-shortcuts in `/tmp/orbit-release-3361834-remaining.log` on the same
unchanged bundle. These three logs together are the candidate's evidence; the
remaining run is not yet complete.

The library toolbar screenshot at `/tmp/orbit-library-toolbar-aligned.png` was
inspected and its geometry check passed: stock toggle and input group are both
36px with aligned top edges. Note template disclosure capture was also inspected;
long source content scrolls in the properties panel while the editor footer stays
fixed. Final review/media/preferences visual evidence remains outstanding.

### Completed candidate regression and gallery — December 2

All **46** current `test:mac` commands have passing evidence on **336.18.34**.
The manifest was compared programmatically against the initial log through
redesigned-workspace, the corrected standalone browser-toggle pass and the
completed remaining-manifest log. There are zero missing commands. This is a
split run after a test synchronization correction, not an uninterrupted pass.
`/tmp/orbit-release-check-followup.log` also records all eight type checks plus
format/lint passing. Screenshots use the same packaged build.

The requested offline gallery contains 21 fresh packaged screenshots at
`/Users/suneettipirneni/.codex/visualizations/2026/11/29/01a22854-4229-7900-bffd-09f6063e04c2/orbit-gallery-dec2/index.html`.
It covers library/deck details, review question/answer, browser/inspector/selection/
context menu/filter builder, editor/templates, statistics, note types, media,
collection tools, backups, import mapping, export and preferences/network dialog.
Category filtering, all 21 embedded images, the full-size viewer and Escape
were verified. All disposable gallery instances were closed. The first gallery
attempt left an OS file dialog open; only that disposable instance was terminated,
and import was recaptured using a generated TSV and a controlled file-picker result.

Source tooling now includes `native/generate-deck-seeds.ts`, which regenerates
both export schema seeds through Node and the pinned native Anki API without
Python. A fresh generation passed integrity/empty-table checks, and every table,
index and trigger definition matched the shipped schemas 11 and 18. Timestamps
are fresh, so this does not claim byte-identical SQLite files. No runtime asset
was replaced. Broader source-delivery audit remains open.

### Source rehearsal and import selector correction — December 2

The source-only inventory is 1,460 files / 5,236,053 bytes before adding the source
build guide; it excludes generated design boards/screenshots, private collections,
credentials, caches, dependencies and bundles. No symlinks, files over 5 MiB or
credential-pattern matches were found. Retained pickle account/session values are
explicitly synthetic fixtures; the Mnemosyne and legacy Anki package fixtures have
upstream provenance. Local Git was initialized for audit only: no commit or push.
The remote was read-only verified as public `suneettipirneni/orbit`, default main.

Independent source directory:
`/var/folders/1v/_pt1s9bd3m7c971lh6kbdhf00000gn/T/orbit-source-rehearsal-xiCMGN`.
Locked offline install passed (474 reused packages). Full source build passed with
zero Turbo cache hits in 1m54.63s, rebuilding Rust and frontend from source with
pinned fetched inputs. Packaging produced 336.18.54 in that independent directory;
its packaged collection smoke test reviewed/reopened successfully and checked the
runtime/notice assertions. Logs: `/tmp/orbit-source-install.log`,
`/tmp/orbit-source-build.log`, `/tmp/orbit-source-rehearsal-package.log`,
`/tmp/orbit-source-rehearsal-smoke.log`. This is not a byte-identical build claim.

Gallery inspection found import's selected Default deck rendered as numeric ID 1
when the overview omitted the empty deck. Import previews now include their full
named deck targets, also refreshed on reparsing; the stock Select uses those
instead of the filtered overview. API regression and all workspace checks pass.
Main build 336.18.54 passed a packaged assertion that the hidden Default deck is
named correctly. Screenshot: `/tmp/orbit-import-targets-fixed/17-import.png`.
The 21-screen gallery remains the earlier 336.18.34 capture, not silently relabeled.

The opt-in real-focus test (`auto-advance-audio.ts --native-focus`) failed its
initial foreground assertion: this automation session could not activate the
review window even with Electron's focus request. It did not proceed to Finder
switching. Synthetic IPC blur coverage is still passing, but real Mac app-switch
and audible speech remain unverified. Test processes were cleaned up.

## Native quit follow-up

After the successful real Finder focus check, the native quit request timed out
in computer use. Orbit remained listed/running and subsequent accessibility
requests timed out. `/tmp/orbit-native-quit-sample.txt` shows the main thread
mostly waiting in the normal macOS event loop, so this does not establish an
application deadlock. Verify native shutdown before release; do not interpret
the failed UI observation as successful cleanup.

## Profile management implementation slice

The shared profile store now validates names, serializes mutations, prevents
case-insensitive collisions, ignores symlink profiles and refuses to move an
active collection. Creation uses an injected collection initializer; removal
uses an injected recoverable-trash operation. Rename preserves the whole profile
folder. Three focused tests cover failed initialization cleanup, concurrent name
collisions, active-profile protection, symlinks, trash failure and preservation
of collection/media/settings files. Desktop TypeScript and focused lint pass.
Existing startup and switching now use the shared profile listing function.

Creation/rename/removal are not yet exposed in the app. Remaining work: wire the
collection initializer and Electron trash handler, provide stock dialog controls,
handle active-profile changes through a safe close/restart flow, and verify the
packaged lifecycle and persistence. This slice does not close the parity gate.

Profile management now has stock Dialog/Field/Input/Button controls reached from
Manage profiles in the profile menu. The workspace-only IPC validates the sender
and operation; card frames cannot use it. New collections are initialized in an
isolated Electron utility process. Build **336.22.42** passed the new packaged
profile-manager check: duplicate rejection, actual native collection creation
and reopen, rename with media preservation, removal cancellation, recoverable
Trash handoff and active-profile protection. The removal test substitutes a
local recoverable destination for system Trash; it does not claim a real Finder
Trash round trip. The profile dialog capture was inspected. All eight workspace
type checks, formatting and lint pass. The Mac manifest now includes this check.

Remaining profile work includes switch/relaunch and draft-close behavior with
the new manager, plus active-profile lifecycle handling. The earlier source-only
inventory and staged snapshot predate these files and must be refreshed before
publication. The full 46-command result applies to 336.18.54; later targeted
checks do not constitute a full-manifest result on 336.22.42.

### Profile switch shutdown ordering — December 2

Build **336.22.48** passes the new packaged profile-switch regression. Selection
now requests collection shutdown first; only a clean exit commits the next profile
and schedules relaunch. Failed shutdown, unavailable destinations, failed preference
writes and concurrent switch requests are covered by focused unit tests.

The packaged check uses real native collections and real app shutdown, captures
the relaunch request, and owns the subsequent launch for cleanup. It verifies the
selected profile opens and the old collection can be reopened. It does not claim
a fully automatic OS relaunch check. Evidence: /tmp/orbit-profile-switch-test.log.
All six profile store/transition tests, desktop types and focused lint pass.

Unsaved note drafts still require a native quit/profile-switch guard; in-app
navigation has discard confirmation, but native shutdown currently bypasses it.
This remains a release gate. The Mac manifest includes the new profile-switch
command (49 commands); a complete run on this build has not been performed.

### Unsaved-work shutdown guard — December 2

Build **336.22.51** adds a stock shared-library Dialog before native quit or profile
switch when note, template or note-field drafts are dirty. Saving/uploading blocks
shutdown; canceling clears the pending profile transition. Only the workspace main
frame can answer the current quit request, using its per-request token. Collection
shutdown begins after acceptance, preserving save access after cancellation.

The packaged profile-switch test passed native quit cancellation, retained note
content, profile-switch cancellation, retry, explicit discard, clean exit and
opening the selected profile. The test captures relaunch rather than leaving an
unowned OS-launched instance. Four transition unit tests and `pnpm check` pass
(all eight type checks, formatting and lint). Evidence: `/tmp/orbit-exit-test.log`
and `/tmp/orbit-exit-final-check.log`. The stock confirmation was visually inspected
in `orbit-unsaved-quit.png` under the macOS temporary directory.

Remaining verification: template/field draft behavior in the packaged app, other
editable surfaces, early-loading shutdown and the full current Mac manifest.
These results do not constitute complete unsaved-work coverage or release sign-off.

### Expanded draft guards and startup close — December 2

Build **336.22.56** guards deck options, filtered-deck drafts, LaTeX, custom
scheduling, approved domains, study preferences and backup retention in addition
to notes/templates/fields. A renderer-ready handshake bypasses the confirmation
round trip before React is mounted. Only main-frame navigation resets readiness;
a packaged regression caught and corrected an earlier iframe-loading reset.

Targeted packaged checks passed note/field preservation after canceled quit,
canceled profile switching and retry, template destination preservation after
canceled quit, LaTeX text preservation, and clean exit with renderer scripts
blocked on reload. Logs: `/tmp/orbit-exit-surfaces-tests.log`.

Workspace `pnpm check` passed format/lint and all eight type checks. `pnpm test`
passed all eight tasks in 1m20.956s, including 109 collection tests and the
editor/statistics/filtered-builder browser audits. Logs:
`/tmp/orbit-exit-release-check.log`, `/tmp/orbit-exit-release-tests.log`.
The 49-command Mac run is still active in `/tmp/orbit-mac-3362256.log`; do not
interpret these targeted/workspace results as a full Mac pass.

The refreshed source inventory is 1,477 files / 5,306,241 bytes before this
append. There are no symlinks, files over 5 MiB, bundled collection/build/cache
paths or matches for the checked credential patterns. This is a limited scan,
not a universal secret-detection guarantee. Staging still needs refreshing.

### Complete 336.22.56 regression — December 2

All **49** packaged Mac manifest commands passed in one uninterrupted run,
exit 0, in `/tmp/orbit-mac-3362256.log`. This includes the new native quit/draft
and early-loading checks, real Finder normal-quit/host-loss cleanup, browser
virtualization, reviewer media variations and approved-domain enforcement.
The profile-manager log includes an expected duplicate-name rejection; the test
asserts recovery and completes successfully.

A subsequent source change allows active-profile rename/removal after clean
collection shutdown, and waits for in-flight profile creation before exiting.
Nine focused store/transition tests and `pnpm check` pass. A new packaged
profile-active test is added (the manifest is now 50 commands). Its packaged
verification is pending; the completed 49-command result above remains tied to
336.22.56 and is not evidence for these subsequent source changes.

### Active-profile lifecycle verification — December 2

Build **336.23.4** passes active-profile rename and removal, existing profile
management and draft-protected switching. Rename/removal run only after the
collection closes cleanly. Rename preserves the whole profile directory;
removal hands it to recoverable Trash and opens another profile. Removing the
last profile is disabled and rejected by the store. In-flight profile creation
finishes before normal shutdown. The packaged removal test substitutes a local
recoverable directory for OS Trash and owns relaunch; it does not claim a real
Finder Trash round trip or unattended OS relaunch. Evidence:
`/tmp/orbit-active-tests.log`. Nine focused tests and all workspace source checks
pass. The complete **50**-command manifest is now running on this same build in
`/tmp/orbit-mac-336234.log`; its result remains pending.

The user has been asked to confirm audible read-aloud output. Automated playback
and focus behavior have passing evidence, but actual speaker/headphone output
has not been inferred from those tests. No publication has occurred.

### Final packaged result — December 2

All **50** commands in the run started for 336.23.4 completed uninterrupted with
exit 0 (`/tmp/orbit-mac-336234.log`). The additional retained
`profile-relaunch.mjs` passed on that same artifact after its addition. It launches
the real executable without the Electron test inspector, lets Orbit relaunch
itself, observes the selected second profile and verifies native clean quit.
Only uniquely marked disposable processes are eligible for cleanup. An initial
observation attempt attached CDP before the Electron renderer existed; waiting
for the actual workspace target resolved the test-harness issue. Evidence:
`/tmp/orbit-profile-relaunch-final.log`. All **51** current manifest commands
therefore have passing evidence on 336.23.4; the 51st ran separately.

Profile lifecycle verification is complete for create, inactive/active rename,
inactive/active recoverable removal, last-profile protection, canceled drafts,
retry, real relaunch, reopen and collection/media/settings preservation. The
remaining verification gate is audible speaker/headphone output; the user's
confirmation question is still pending. Publication remains deferred until that
gate is resolved. No remote changes have been made.

### Hardware confirmation and release decision — December 2

The user answered **“I can hear it”** to the outstanding read-aloud question.
This closes the audible-output gate with user-observed hardware evidence,
separately from automated playback timing. No V1 implementation or verification
items remain in the consolidated checklist. Add-ons, AnkiWeb integration and
mobile remain explicitly excluded V2 scope.

The authorized public repository was reverified as `suneettipirneni/orbit`,
default branch main, push/admin access, not archived, main not protected.
Its observed pre-replacement head is
`9d1bad230b1c60ca7119227cd5fc95110522030a`. Publication must use this exact
lease and verify the resulting remote head. This observation alone does not
claim that a push has occurred.
