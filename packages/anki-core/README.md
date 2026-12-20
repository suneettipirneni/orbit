# Orbit Anki core

This Rust crate embeds Anki 26.09.4. Desktop loads the Node-API
addon exported by `@orbit/anki-core` through [`@orbit/anki.js`](../anki.js/README.md).
On iOS, Swift links the static library and calls the C interface in `src/ios.rs`.

Run `pnpm --filter @orbit/anki-core build` to produce `dist/orbit-anki.node`
and its license notices. The shared [build tools](../../tools/anki-build/build.ts)
verify and patch pinned sources in `.cache/` before Cargo runs. The iOS build
uses the same preparation step with `--prepare-only`.
