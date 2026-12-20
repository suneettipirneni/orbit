#!/bin/sh
# Both Rust suites must read profiles with the tools from the same rustc.
set -eu
run=$1
object=$2
out=$(dirname "$run")
tools="$(rustc --print sysroot)/lib/rustlib/$(rustc -vV | sed -n 's/^host: //p')/bin"
"$tools/llvm-profdata" merge -sparse "$run"/*.profraw -o "$run/coverage.profdata"
ignore='(/tests/|/\.cargo/|/rustc/|/target/)'
set -- "$object" -instr-profile="$run/coverage.profdata" -ignore-filename-regex="$ignore"
if [ -f "$run/objects" ]; then
  set -- "$@" @"$run/objects"
fi
"$tools/llvm-cov" export -summary-only "$@" > "$out/summary.json"
"$tools/llvm-cov" report "$@" > "$out/lines.txt"
tail -1 "$out/lines.txt"
