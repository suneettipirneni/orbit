#!/usr/bin/env bash
# Use the LLVM tools shipped with this rustc. Install them once with
# rustup component add llvm-tools-preview. A fresh profile directory
# prevents a stale executable or previous run from inflating coverage.
set -euo pipefail
cd "$(dirname "$0")"
tools="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | awk '/^host:/ { print $2 }')/bin"
out="$PWD/target/coverage"
mkdir -p "$out"
run="$(mktemp -d "$out/run.XXXXXXXX")"
export LLVM_PROFILE_FILE="$run/%m-%p.profraw"
export RUSTFLAGS="-C instrument-coverage"
cargo test --locked --lib --tests --message-format=json --target-dir "$out" >"$run/tests.json"
"$tools/llvm-profdata" merge -sparse "$run"/*.profraw -o "$run/results.profdata"
objects=()
while IFS= read -r path; do
  if (( ${#objects[@]} )); then objects+=(-object "$path"); else objects+=("$path"); fi
done < <(python3 - "$run/tests.json" <<'PY'
import json, sys
for line in open(sys.argv[1]):
    if not line.startswith("{"): continue
    data = json.loads(line)
    if data.get("executable") and data["profile"]["test"]:
        print(data["executable"])
PY
)
args=("${objects[@]}" -instr-profile="$run/results.profdata" "$PWD/src")
"$tools/llvm-cov" show "${args[@]}" >"$out/lines.txt"
"$tools/llvm-cov" report "${args[@]}" | tee "$out/report.txt"

# Check exact missed counts. A percentage rounded to 100.00 can hide
# untested code as the library grows. Fail closed if LLVM changes format.
"$tools/llvm-cov" export -summary-only "${args[@]}" | python3 -c '
import json, sys
totals = json.load(sys.stdin)["data"][0]["totals"]
for name in ("lines", "functions"):
    stats = totals[name]
    if not stats["count"] or stats["covered"] != stats["count"]:
        sys.exit(f"Expected full {name} coverage. See target/coverage/lines.txt")
'
