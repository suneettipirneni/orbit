#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
out="$(pwd)/coverage/rust"
mkdir -p "$out"
run=$(mktemp -d "$out/run.XXXXXX")
trap 'rm -rf "$run"' EXIT
export LLVM_PROFILE_FILE="$run/%m-%p.profraw"
export RUSTC_WORKSPACE_WRAPPER="$PWD/scripts/coverage/rustc.sh"
export CARGO_INCREMENTAL=0
for crate in packages/sync-engine apps/sync packages/sync-client/sqlite; do
  cargo test --locked --manifest-path "$crate/Cargo.toml" --target-dir apps/sync/target --message-format=json >>"$run/artifacts"
done
# Run the same disposable relay fixtures against an instrumented binary.
# The relay flushes its counters on graceful shutdown.
cargo build --locked --manifest-path apps/sync/Cargo.toml --bin orbit-sync
cp apps/sync/target/debug/orbit-sync "$run/relay"
unset RUSTC_WORKSPACE_WRAPPER CARGO_INCREMENTAL
cargo build --locked --manifest-path apps/sync/Cargo.toml --bin orbit-sync
(cd apps/sync && ORBIT_SYNC_BINARY="$run/relay" node --test 'test/*.test.ts')
node --input-type=module - "$run/artifacts" <<'JS' > "$run/objects"
import { readFileSync } from "node:fs";
for (const line of readFileSync(process.argv[2], "utf8").trim().split("\n")) {
  if (!line.startsWith("{")) continue;
  const item = JSON.parse(line);
  if (item.executable && item.profile.test) console.log(JSON.stringify("-object=" + item.executable));
}
JS
sh scripts/coverage/llvm.sh "$run" "$run/relay"
