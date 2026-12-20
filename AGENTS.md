# Working in Orbit

Start with the feature or command name. For example, `rg -n -w browserMatchIds apps/api/src packages/{contracts,collection}/src` traces a search across the API and collection without loading the rest of the workspace.

## Following a command

1. **Contract.** Find the input and output in `packages/contracts/src`. The package index composes feature interfaces into `Commands`. Reuse `Commands["name"]["input"]` in consumers so changes reach callers at compile time.
2. **Caller.** Web features live in `apps/web/src/components` and call `apps/web/src/lib/api.ts`. Electron owns windows and IPC in `apps/desktop/src`. Mobile routes live in `apps/mobile/app`, with screens in `apps/mobile/src` and the native bridge in `apps/mobile/modules/orbit-anki/ios`.
3. **HTTP boundary.** In `apps/api/src`, `server.ts` owns the listener, `route-context.ts` owns per-listener resources, and `http.ts` authenticates requests. Follow `dispatch.ts` to the matching `*-routes.ts` or `study/routes.ts`. Some contracts are host-only. Validate renderer input and desktop access in the route. Return `undefined` synchronously for a miss. A promise claims the request even if it resolves to null. Cover rejections in `apps/api/test/route-boundaries.test.ts`.
4. **Collection.** `packages/collection/src/native/owner.ts` assembles feature handlers. For API snapshot reads, use `collectionReads.current` in `apps/api/src/collection-reads.ts`. Its callback can retry. Keep writes outside it. Check `apps/api/src/commit-notices.ts` when changing how other windows learn about writes.

## Feature entry points

- Web screen changes start in `apps/web/src/components/workspace/active-screen.tsx`. The profile shell keeps the deck library mounted across navigation. For transitions and editor state see `use-workspace-navigation.tsx`.
- For card browser results and selection see `card-browser/use-browser-results.ts` and `use-browser-selection.ts` on web. Mobile pagination lives in `apps/mobile/src/use-browser-pages.ts`.
- For collection history see `packages/collection/src/native/time-machine.ts` for write tracking, `timeline-snapshot.ts` for before and after values and `timeline-queries.ts` for reads. Mobile applies its own filters in `apps/mobile/src/history-window.ts`.

## Sync and desktop

- [Follow one offline answer](docs/sync-walkthrough.md) from the local writer through the relay. Study operations live in `packages/study-sync`. In `packages/sync-client/src`, start with `session/channel.ts` for wake and retry behavior or `relay/pipeline.ts` for transfers. An upload receipt can skip resending a batch. Only local replay advances the saved cursor.
- In `packages/sync-engine/src`, `log/append.rs` commits the batch before `log/page.rs` builds the reply. Keep `protocol.rs` serialization aligned with the client's `relay/delta.ts`. The end-to-end wire assertions live in `apps/sync/test/delta.test.ts`.
- In `apps/desktop/src`, use `CommandHandlers` to pair command inputs and receipts. Study actions share a queue in `desktop-study.ts`. File operations capture the profile generation before queueing in `desktop-transfers.ts`. See `quit-guard.ts` for close confirmation and `account-storage.ts` for profile-bound sign-in persistence.

## Local checks

- Use Node 24 and the pnpm version in the root package manifest. Run `pnpm install --frozen-lockfile` per checkout. Turbo also discovers Rust crates from the root Cargo workspace. Keep the root lockfile and the Rust input globs in `turbo.json` current. The workspace shares the global virtual store.
- `pnpm check` covers formatting, lint and types. `pnpm test` runs workspace suites and builds their dependencies. For a focused API run after the build, use `pnpm --filter @orbit/api test`.
- For missing `.venv/bin/python` fixtures, run `pnpm setup:compatibility`. If Turbo restored native outputs without the Anki proto sources, run `node packages/anki-core/native/build.ts --prepare-only` for the writer inventory test.
- `pnpm coverage` measures workspace JS/TS and Rust. See [line coverage](README.md#line-coverage) for prerequisites and report paths. 90% is a guideline. The weekly and manual report does not block releases. Add new runtime entry points to the inventory in `scripts/coverage/report.mjs` when introducing another source root.
- `pnpm --filter @orbit/sync-client coverage` checks client coverage. Run `cargo test --locked --manifest-path packages/sync-engine/Cargo.toml --target-dir apps/sync/target` for the Rust engine.
- See [verification](README.md#verification) for Electron and packaged macOS checks. The ordered packaged scenarios live in `apps/desktop/test/packaged-suite.ts`.

When interacting with Cloudflare, use the cf CLI unless the project has a Wrangler configuration file.
