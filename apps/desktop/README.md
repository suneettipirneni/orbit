# Orbit desktop

`@orbit/desktop` hosts the React workspace in Electron. It owns native windows, menus, profile selection, file dialogs and shutdown. The [local API](../api/README.md) serves the [web UI](../web/README.md), and a utility process owns the [collection](../../packages/collection/README.md).

## Run with a disposable profile

After [source setup](../../README.md#run-from-source-on-macos), run this from the repository root on macOS.

```sh
ORBIT_DATA_DIR="$(mktemp -d)" pnpm desktop
```

The directory survives quit. To reopen the same test collection, set `ORBIT_DATA_DIR` to a fixed test directory instead. Without the override, Orbit uses its usual application data directory.

## Find the right process

- **Startup and profiles.** [Startup](src/start.ts) connects the app lifecycle to [profile transitions](src/profile-transition.ts) and the [collection process](src/collection-process.ts). Check [quit handling](src/quit-guard.ts) when adding work that must finish before exit.
- **Commands.** [CommandHandlers](src/command-handlers.ts) pairs each input with its return type. Unhandled commands fall through to the owner. [Study actions](src/desktop-study.ts) share a queue. [Transfers](src/desktop-transfers.ts) capture the profile generation before queueing so a delayed operation cannot silently target a new profile.
- **Windows.** Start with the [workspace](src/window.ts), [preview](src/preview-window.ts) or [review window](src/study-review-window.ts). The [workspace preload](src/workspace-preload.cjs) and [study preload](src/study-preload.cjs) expose window-specific integrations.

## Verify

From the root, use `pnpm --filter @orbit/desktop check` for types and `pnpm test:desktop` to build and exercise live Electron windows. For macOS packaging changes, `pnpm test:mac` builds the app and runs the [packaged scenarios](test/packaged-suite.ts). See [workspace verification](../../README.md#verification) for prerequisites.
