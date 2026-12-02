# V1 release handoff

The active goal covers the local Electron desktop app only. Add-ons, AnkiWeb integration and mobile apps are excluded from this goal; do not pursue V2 work under it.

The consolidated outstanding gates and current full-regression findings are in
[the V1 release checklist](v1-release-checklist.md). Historical checkpoints below
remain evidence for their tested builds, not proof that the latest build is ready.

## Published source release

On December 2, the user-authorized replacement of
[`suneettipirneni/orbit` main](https://github.com/suneettipirneni/orbit) succeeded.
Source commit: `0a74f965c6f61b3631b7249719f7a87edc1cb215`.
The push used `--force-with-lease` against the freshly observed prior head
`9d1bad230b1c60ca7119227cd5fc95110522030a`. GitHub's resulting commit/tree matched
the local source release; its recursive inventory returned all 1,479 files without
truncation. This receipt is recorded in a subsequent documentation-only commit.

Mac artifact: `apps/desktop/dist/Orbit.app`, **0.1.0 (336.23.4)**. All 51 current
packaged checks have passing evidence on that artifact (50 uninterrupted plus
the separate actual-relaunch check). Workspace tests/checks passed, the user
confirmed audible read-aloud output, and no Orbit processes remained after tests.
Generated bundles and private collections are excluded from GitHub. Build from
the published source using [source-build.md](source-build.md).

## Authorized publication

The user explicitly requested replacing the existing code in their Orbit GitHub repository with this workspace, using a force push to `main`, after V1 is complete and verified. Do not publish intermediate builds under this authorization.

The connected GitHub repository search verified `suneettipirneni/orbit` on December 1, 2026: https://github.com/suneettipirneni/orbit. Its default branch is `main`, and the connected account has push/admin access. No remote changes were made during this check. Fetch the live branch head at publication time; this lookup is not a lease for a future force push.

Before publishing:

- Reverify the resolved user-owned Orbit repository before publishing.
- Audit V1 requirements against current implementation and test evidence; keep unresolved desktop parity gaps open.
- Prepare a source-only release: exclude collections, credentials, disposable fixtures, build products and local caches; include reproducible manifests and source assets.
- Fetch and inspect the current `main` head immediately before replacement. Use an explicit lease against that observed commit for the authorized force push.
- Verify remote `main` points to the intended release commit after publication.

## Current verification checkpoint

December 2: all 49 then-current packaged Mac commands passed on **336.22.56**.
Workspace checks and all eight test tasks passed. Current artifact **336.23.4**
adds active-profile lifecycle handling and passed the expanded 50-command run.
The additional actual-relaunch regression also passed on that build, covering
all 51 current manifest commands across those two runs. See [V1 release checklist](v1-release-checklist.md)
for exact logs. The user confirmed audible read-aloud output on December 2,
closing the final hardware verification gate. The source is ready for the
authorized main-branch replacement.

## Historical December 1 checkpoint

Packaged build **335.15.44** completed the full `pnpm test:mac` manifest on December
1, 2026 with exit code 0. Log: `/tmp/orbit-packaged-full-current.log`. Coverage
includes Node-only review and reopen, Finder imports and process cleanup, native
file panels, import/export/restore, browser selection/menus/sources, bidirectional
preview pagination, statistics, image occlusion, deck settings, timers, automatic
advance, custom scheduling and batch FSRS optimization. The local `pnpm test`
suite also passed before the source-tree management addition; targeted packaged
sidebar/tag-manager tests and `pnpm check` passed for that addition.

This is a verification checkpoint, not a completed V1 audit or publication. The
remaining browser parity inventory, app-wide fine-grain visual review, native
focus/audio limitations, source licensing/reproducibility audit, and final remote
publication verification remain open. Root ignore rules now exclude local env
files and live collection/backup files while retaining example env files and
intentional imported-format compatibility fixtures.

## Packaging attribution checkpoint

Build **335.16.10** includes generated `THIRD_PARTY_NOTICES.txt`, a versioned
production npm inventory, and supplemental-notice provenance in `Contents/Resources`.
The collector covers 175 installed production dependency versions, including the
frontend/UI closure bundled by Vite. It retains installed license/notice texts,
checksum-verifies vendored supplemental texts, and preserves SQLite's embedded
attribution. Fluent and Embla supplemental texts come from the npm publication
revisions. The `react-remove-scroll-bar` npm gitHead cannot be resolved in its
declared repository; its immutable upstream LICENSE revision is retained with
that limitation explicitly recorded in the provenance file. This is not a claim
that the complete distribution licensing audit is finished: native Rust dependency
notices and the publication-revision mismatch remain to reconcile.

The packaged collection check asserts attribution for React, Base UI, Inter and
SQLite, rejects workspace paths in the notice output, and still verifies that no
Python/Qt runtime is present. Review and reopen in packaged Node passed. `pnpm
check` passed before the extra notice assertions; desktop TypeScript passed after
them. Root ignore rules now also exclude `.pnpm-store/` (916 MB locally).

## Native attribution checkpoint

Build **335.16.18** ships `THIRD_PARTY_NOTICES.native.txt`, a target-specific
inventory and supplemental-source provenance beside the native addon. The
collector walks Cargo's locked macOS dependency graph, including build
dependencies, and records 367 crate versions. It follows upstream license
symlinks and checksum-verifies supplemental files keyed to exact crate versions.

The packaged collection check passed on December 1, 2026: it verifies attribution
for Anki, N-API, FSRS, percent-encoding-iri and intl_pluralrules, rejects local
workspace paths in the notices, scans for Python/Qt artifacts, and reviews and
reopens a collection using packaged Node. `pnpm check` passed at
`/tmp/orbit-native-final-check.log`; package output is at
`/tmp/orbit-native-package.log`.

This does not close the licensing gate. `htmlescape` 0.3.1 has declared license
metadata but no discovered license-text file; the packaged test explicitly tracks
that omission and fails on additional omissions. The difflib supplemental text's
publication-revision match is unverified, as is the npm remove-scroll-bar case
above. Anki's upstream LICENSE is a declaration, not the full AGPL text; the
distribution still needs the complete applicable license texts and the final
source-license/reproducibility audit before publication.

## December 2 license text checkpoint

Official full AGPL-3.0 and Apache-2.0 texts are now vendored under `licenses/`,
with publisher URLs and content hashes, and copied by Mac packaging. htmlescape
0.3.1's published manifest declares Apache-2.0 / MIT / MPL-2.0; its supplemental
notice now supplies the official Apache alternative and records that upstream
omits a project-specific text. Native notice generation reports all 367 package
versions with text and zero omissions. Packaged collection assertions now require
the full AGPL text and zero native omissions. `pnpm check` passes at
`/tmp/orbit-license-check.log`. The updated package assertion still needs to run
on a rebuilt bundle after the current full regression finishes.

This closes neither the publication-revision provenance questions nor the
corresponding-source release audit. The full regression currently running on
336.15.35 predates these packaging-only changes.

The updated packaged collection assertion passed on **336.15.39** during the
December 2 full run: full AGPL text present, zero missing native notice texts,
Node review/reopen and no Python/Qt runtime. The full suite's remaining outcome
is tracked at `/tmp/orbit-dec2-full-mac-final.log`; this packaging checkpoint is
not a full-suite success claim.

## December 2 complete regression and provenance checkpoint

All 40 packaged manifest commands passed serially on **336.15.39** with exit 0
in `/tmp/orbit-dec2-packaged-3361539.log`. This rerun uses the corrected native
menu-availability wait; it does not suppress product failures. The workspace
suite also passed all eight package tasks, and the post-regression format,
lint and type checks passed. A subsequent process scan found no matching Orbit
test profiles or running Orbit.app processes.

The difflib 0.4.0 crate's six Rust files and Cargo.toml.orig byte-match upstream
revision `f035fb8e656f27119e23eca9d5b996df14f3885e`. Its LICENSE also matches the
vendored supplemental notice. File hashes and the locked crate checksum are in
`licenses/provenance/difflib-0.4.0.json`. This establishes source-content
correspondence; the crate has no VCS metadata, so it does not identify a unique
publication commit. The evidence metadata was added after the tested build.

The react-remove-scroll-bar repository still ends at a 2.3.7 manifest while the
installed npm package is 2.3.8. Its supplemental notice remains explicitly marked
as an unverified publication-revision match. No dependency was replaced merely
to make that audit entry disappear. Remaining V1 gates remain in the checklist.

## Source-content reconciliation — December 2

The react-remove-scroll-bar 2.3.8 provenance gap now has reproducible source-content
evidence. All four source files at upstream revision
`8ca9ba5ea52de03308fe8ced94f7b159a44d28ff` compile byte-for-byte into all twelve
published JavaScript files (ES2019, ES-module/ES5 and CommonJS/ES5). Its LICENSE
matches the vendored supplemental notice. The JSON report in
`licenses/provenance/react-remove-scroll-bar-2.3.8.json` records source/output
hashes and compiler version. Run
`node apps/desktop/packaging/verify-remove-scroll-source.ts /path/to/upstream-checkout`
to reproduce. This establishes matching source and license content without claiming
a unique publication commit: the upstream package manifest says 2.3.7 and npm's
2.3.8 gitHead remains unavailable. No package was downgraded. The broader
corresponding-source/reproducibility gate still requires a final release audit.
