#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
out="$PWD/coverage/native"
mkdir -p "$out"
run=$(mktemp -d "$out/run.XXXXXX")
trap 'rm -rf "$run"' EXIT
export ORBIT_COVERAGE_ADDON="$run/orbit-anki.node"
export LLVM_PROFILE_FILE="$run/%m-%p.profraw"

# Match the release build's dependency cache. Only the Orbit crate receives
# instrumentation. Copy the addon before restoring Cargo's normal output.
(
  export DESCRIPTORS_BIN="$PWD/packages/anki-core/.cache/descriptors.bin"
  export CARGO_TARGET_DIR="$PWD/packages/anki-core/native/target"
  manifest=packages/anki-core/native/Cargo.toml
  cargo rustc --locked --release --manifest-path "$manifest" --lib -- -C instrument-coverage
  case $(uname) in
    Darwin) library=liborbit_anki.dylib ;;
    Linux) library=liborbit_anki.so ;;
    *) echo "Native coverage needs macOS or Linux" >&2; exit 1 ;;
  esac
  cp "$CARGO_TARGET_DIR/release/$library" "$ORBIT_COVERAGE_ADDON"
  cargo build --locked --release --manifest-path "$manifest"
)

hook="$PWD/scripts/coverage/native.mjs"
for package in packages/anki-core packages/anki-renderer packages/collection apps/api apps/desktop apps/sync; do
  (cd "$package" && node --import "$hook" --test --test-concurrency=3 'test/*.test.ts')
done
sh scripts/coverage/llvm.sh "$run" "$ORBIT_COVERAGE_ADDON"
