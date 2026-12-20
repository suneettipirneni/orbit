# Orbit collection

`@orbit/collection` owns the live desktop and browser collections. It runs Anki commands in a dedicated process and provides read-only queries for committed data. The [Node binding](../anki.js/README.md) opens the database. The [API](../../apps/api/README.md) chooses which operations a renderer can request.

## Open and close a workspace

[The browser launcher](../../apps/api/src/start.ts) shows the lifecycle. Pass a database path and profile name to [startWorkspaceEngine](src/native/engine.ts), await `ready`, and use `call` with a [typed command](../contracts/README.md). Call `close()` and await `closed` before reusing the profile. [Electron](../../apps/desktop/src/collection-process.ts) provides its own process launcher.

[The owner](src/native/owner.ts) assembles handlers for decks, editing, scheduling, sync and transfers. Put writes through the owner so undo and commit notifications stay consistent.

## Plan a deck change

Use [deckInfo](src/native/decks/branches.ts) for one deck and `branch` for its descendants. When previewing several branches, pass the same name snapshot to each lookup. [Move confirmation](src/native/decks/move-branches.ts) reads a fresh snapshot before writing.

[Deck name validation](src/deck-name.ts) asks Anki to check for collisions. [Filtered deck options](src/filtered-sample-config.ts) supply the allowed sort orders for the editor, preview and live build. Recheck those options when saving because the scheduler settings can change while the editor is open.

## Trace a browser column

[Card rows](src/card-grid-page.ts) use the matched card. [Note rows](src/note-grid-page.ts) aggregate siblings and use the first card for original position and FSRS memory state. A search matching a different sibling still displays those same note values.

[The shared grid reader](src/browser-grid-page.ts) merges metadata in search order and retries once if the database changes or rows disappear. The [API read coordinator](../../apps/api/src/collection-reads.ts) also checks collection identity and can retry a callback. Keep both paths free of writes.

## Compare with Anki

From the repository root after [setup](../../README.md#run-from-source-on-macos), install the optional Python reference environment and run the grid comparisons or the complete suite.

```sh
pnpm build
pnpm setup:compatibility
node --test packages/collection/test/card-grid-page.test.ts packages/collection/test/note-grid-page.test.ts
pnpm --filter @orbit/collection test
```
