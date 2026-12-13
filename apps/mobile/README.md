# Orbit mobile

Orbit for iPhone and iPad uses Expo SDK 58, React Native and Expo Router. Decks, Statistics and Search have independent native navigation stacks. Find decks filters the library. Browse cards stays inside the selected deck, leaving the Search tab independent. Touch and hold a deck to see quick actions. The editor and deck naming open as sheets.

Study is a full-screen session. Expo UI supplies the deck picker, chart controls, study progress and rating buttons. The review card uses Liquid Glass where supported, with a solid surface on older systems and when Reduce Transparency is on. At large text sizes the ratings move into two rows.

## Run locally

Use an Apple silicon Mac with Xcode, CocoaPods, Node 24, pnpm, protoc, and a rustup-managed toolchain compatible with [Orbit’s pinned Anki sources](../../docs/source-build.md). Install an iOS 18 or later simulator. From the workspace root run

```sh
rustup target add aarch64-apple-ios-sim aarch64-apple-ios
pnpm install
pnpm --filter @orbit/mobile ios
```

The first build generates the iOS project, installs pods and compiles the pinned Anki engine. Use a local native build because Expo Go lacks the OrbitAnki module. For an installed debug build, restart Metro with `pnpm --filter @orbit/mobile start`. Use `pnpm --filter @orbit/mobile ios --device` with a configured Apple development team for physical devices.

## Study and transfer

Start with a note, import an Anki deck package from Files, or choose the optional six-card Astronomy deck. Use the plus button in Decks to add a note or deck. Enter `Languages::Italian` for a nested deck. Search accepts Anki search syntax, including `tag:marked`. Use the filter menu to narrow results to due, new or marked cards. Editing an existing note exposes its Anki HTML.

Each installation owns its own collection. Export a deck from desktop Orbit as an `.apkg`, transfer it to Files, and import on the phone. Choose whether to retain the schedule. Import skips existing notes. From a deck’s options, export a copy with media and scheduling through the iOS share sheet. Import and export are for transferring copies. There is no automatic synchronization or reconciliation of review histories.

The native module serializes collection access, renders cards and uses Anki for scheduling. Stock text cards use native reading views. Custom templates use an isolated WebView with scripting and remote resources disabled. Scripted decks, typed answers, MathJax and desktop add-ons are outside this version. New notes use Basic. Android is not configured.

## Check

```sh
pnpm --filter @orbit/mobile check
xcrun simctl list devices available
bash apps/mobile/test-engine.sh <simulator-udid>
```

The isolated Swift package runs collection tests on the simulator with temporary databases. It exercises nested decks, search, note changes, grading, stale ratings, undo and deck package transfer. Generated native projects are ignored. Keep native changes in the local Expo module and the Expo configuration.
