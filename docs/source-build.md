# Building the source release

Orbit's shipped application is Electron + TypeScript/React, a Node collection
owner, and a Node-API binding to the pinned Anki Rust core. Python and Qt are not
part of the application or its packaging path. The optional compatibility fixture
suite uses a separate Python environment to compare behavior with upstream Anki.

## macOS prerequisites and commands

- Node 24 or later; the root manifest pins pnpm 12.23.0.
- Xcode Command Line Tools, Rust/Cargo, `protoc`, `curl`, and `tar`.
- The optional Apple Foundation Models helper builds on Apple silicon when the
  installed macOS SDK is version 26 or later.

```sh
pnpm install --frozen-lockfile
pnpm package:mac
```

Run `pnpm install --frozen-lockfile` in each worktree. Orbit uses pnpm's global
virtual store, so matching dependencies share one installation while workspace
links stay local. If `pnpm store path` points inside the checkout, run the install
with write access to your user-level pnpm store.

Open `apps/desktop/dist/Orbit.app`. Packaging writes a local ad-hoc signature and a
time-based build number. The bundle is not notarized, and this process does not
claim byte-identical signed artifacts across machines.

`pnpm check` runs formatting, lint and workspace types. `pnpm test:mac` builds and
runs the packaged integration suite with disposable collections. The broader
`pnpm test` suite also includes upstream Python fixture generation; prepare that
optional test environment with `pnpm setup:compatibility` (`uv` required). Do not
run compatibility setup to launch or package Orbit.

## Generated inputs and corresponding source

| Output                      | Source and build instructions                                                                                                                                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Native collection addon     | `packages/anki-core/` contains Rust and the Cargo manifest and lockfile. `tools/anki-build/` prepares sources and builds the addon for `packages/anki.js/`. It verifies SHA-256 hashes for Anki 26.09.4 and both translation archives before patching.               |
| FSRS dependency             | `prepare-fsrs.ts` verifies the 6.6.2 crate checksum and applies the checked-in retention candidate changes. Cargo uses the local patched source with `--locked`.                                                                                                     |
| Unicode collation library   | `packages/anki-unicase/unicase.c` and `tools/unicase-build/build.ts`. The Rust generator reproduces the full case-fold table. `tools/unicase-build/verify.ts` compares it with the shipped asset.                                                                    |
| Empty export database seeds | `packages/anki-renderer/scripts/generate-deck-seeds.ts OUTPUT_DIRECTORY`. Native export recreates schemas 11 and 18, then validates emptiness and integrity. See `deck-package-assets.md` for reproduction limits.                                                   |
| Reviewer/MathJax assets     | `packages/anki-renderer/scripts/reviewer-assets.ts` verifies the pinned Anki 26.9.4 distribution checksum and extracts only static CSS/JavaScript/font assets. Upstream Anki source is pinned by the native build; no Python modules from that archive are packaged. |
| Apple cloze helper          | `apps/desktop/native/ClozeSuggestion.swift`, compiled by `packaging/cloze-helper.ts` when supported.                                                                                                                                                                 |
| Frontend                    | `apps/web` and `packages/ui`, built by Vite from the pnpm lockfile. Local Inter/font/icon assets are included.                                                                                                                                                       |

The package includes full AGPL/Apache texts, upstream notices, the native dependency
inventory and npm dependency notices. Supplemental source-content comparisons for
difflib and react-remove-scroll-bar are recorded under `licenses/provenance/`.
Those comparisons do not assert an unavailable publication commit.

## Source-only publication boundary

The release excludes local collections, credentials, `.venv`, dependency stores,
compiled outputs, build caches and generated design screenshots/reference boards.
Synthetic and attributed upstream fixtures under `test/fixtures` remain part of
source because they are required for compatibility tests. In particular, the
legacy profile pickles contain synthetic account/session values, not user data.
No live collection is needed to build or test the app.

The December 2 source rehearsal copies only Git-included source into an independent
temporary directory. Its locked offline dependency install passed with 474 reused
packages and no original `node_modules` symlinks. The complete native/frontend
build passed in 1m54.63s with zero Turbo cache hits. After syncing the import
selector correction, the independent copy produced Mac build 336.18.54, whose
packaged collection test reviewed a card, reopened its saved state and checked
the runtime/notice inventory. Logs are recorded in the release checklist. This
rehearsal reuses the machine's pnpm/Cargo download caches and installed toolchain,
but none of the original workspace's native targets or frontend build outputs.
