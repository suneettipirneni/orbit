# Anki Unicode collation

`@orbit/anki-unicase` supplies the same case-fold table to the TypeScript deck reader and the macOS SQLite extension. The renderer loads the extension for read-only metadata queries when available.

- `pnpm --filter @orbit/anki-unicase build` compiles `unicase.c` on macOS using the shipped folds.
- `pnpm --filter @orbit/anki-unicase test` runs the Rust generator in `src/main.rs` and checks the table byte for byte against pinned unicase 2.6.0.

See [deck package assets](../anki-renderer/src/node/package/deck-package-assets.md) for reproduction instructions and provenance.
