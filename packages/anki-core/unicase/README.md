# Anki Unicode collation

`@orbit/anki-core` supplies the same case-fold table to the TypeScript deck reader and the macOS SQLite extension. The Node adapter loads the extension for read-only metadata queries when available.

- `pnpm --filter @orbit/anki-core build` compiles `unicase.c` on macOS using the shipped folds.
- `pnpm --filter @orbit/anki-core test` runs the Rust generator in `src/main.rs` and checks the table byte for byte against pinned unicase 2.6.0.

## Reproducing the table

`unicase-fold.txt.gz` stores the case-folding output of unicase 2.6.0, the version pinned in Anki 26.09.4. Each UTF-8 line begins with one scalar followed by its folded scalar sequence. The generator enumerated all Unicode scalars and retained those whose folding changed the original scalar. SQLite uses this table to order case-insensitive name indexes just as Anki does. The table is distributed under the accompanying MIT license. [unicase 2.6.0](https://crates.io/crates/unicase/2.6.0) · [Anki dependency lock](https://github.com/ankitects/anki/blob/26.09.4/Cargo.lock)

Reproduce the fold table using the checked-in Rust generator and Cargo lockfile:

```sh
node tools/anki-build/verify-unicase.ts
```

Add `--offline` when the pinned Cargo dependencies are cached. The verifier uses
unicase's public hashing implementation to obtain each scalar's folded UTF-8
sequence and compares all output bytes against the decompressed shipped asset.
It does not modify the asset. The December 2 verification compared all 1,112,064
Unicode scalar values and matched 9,971 output bytes, SHA-256
`739621ce7084f1a090111b023b698cf0bc7af5cd62f97df08d537ec7a90d24ef`.
To regenerate the text for inspection, run `cargo run --locked --quiet
--manifest-path packages/anki-core/unicase/Cargo.toml > folds.txt`.
