# Orbit study clients

`@orbit/study-sync` connects study features to the local collection and [sync client](../sync-client/README.md). Its [main entry](src/index.ts) works outside React. Use `@orbit/study-sync/react` for subscriptions in a component.

## Walk a deck tree

[visitDeckTree](src/home/decks.ts) visits parents before children and supplies the canonical path, parent and relative depth. Return `false` to skip a collapsed branch. The [mobile index](../../apps/mobile/src/deck-index.ts) keeps IDs as decimal strings. Only `workspaceDecks` converts them to the numeric IDs used by the web workspace.

## Trace a rating

1. The [mobile adapter](../../apps/mobile/src/collection.ts) provides a [StudyHost](src/collection.ts) with a string-based command channel and a private media URL.
2. [createReviewer](src/reviewer.ts) requests a turn and binds its media URL. Grade with the displayed turn's token and the session ID. A card ID alone cannot identify a particular presentation.
3. If the reply is lost, `gradeResult` looks up the original receipt. The [review session](../../apps/mobile/src/use-review-session.ts) uses that receipt for undo. [Review handoff](src/review-handoff.ts) describes outstanding sync work when the queue ends.

## Choose an entry point

- [Browser](src/browser.ts), [editor](src/editor.ts) and [shelf](src/shelf.ts) provide feature-specific clients. [Home](src/home/index.ts) supplies dashboard data.
- [Queries](src/queries.ts) declare which table changes refresh computed views. Check these dependencies when a screen shows stale counts.
- [Provisioning](src/provision/index.ts) and [pairing](src/provision/pairing.ts) handle account and device setup. [React bindings](src/react.ts) expose conflict, attachment and review subscriptions.

## Check changes

From the repository root, run `pnpm --filter @orbit/study-sync check` and `pnpm --filter @orbit/study-sync test`. When changing the sync schema, run `cargo run --locked --manifest-path apps/sync/Cargo.toml --example bindings -- --check`. Omit the final `-- --check` to regenerate the [topic map](src/topics.generated.ts) and its paired Rust files with the [bindings generator](../../apps/sync/examples/bindings.rs).
