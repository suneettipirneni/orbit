#!/usr/bin/env bash
# Keep this run's Turbo entries only. This bounds snapshots across commits
# and keeps the same build out of every downstream test cache.
set -euo pipefail
mv .turbo/cache .turbo/previous
mkdir .turbo/cache
jq -r --arg task "$1" '.tasks[] | select(.task == $task and .command != "<NONEXISTENT>") | .hash' .turbo/runs/*.json |
  while read -r hash; do
    mv .turbo/previous/"$hash"* .turbo/cache/
  done
test -n "$(ls -A .turbo/cache)"
