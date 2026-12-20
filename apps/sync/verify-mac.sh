#!/bin/bash
# Run the same native and UI checks as the next branch. Only disposable
# profiles contact the loopback server. Never point this at a user's data.
set -euo pipefail
cd "$(dirname "$0")/../.."

# The individual tests let developers opt into heavyweight hosts. Here
# missing a host must fail the run. Otherwise a green check could mean
# the phone never actually exchanged a single review with the Mac.
: "${ORBIT_SYNC_SIMULATOR:?Set ORBIT_SYNC_SIMULATOR to an available iOS simulator UDID}"
export ORBIT_SYNC_BROWSER=1
export ORBIT_SYNC_DESKTOP=1
export ORBIT_TEST_CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
if [[ ! -x "$ORBIT_TEST_CHROME" ]]; then
  echo "Install Google Chrome in /Applications before running browser tests." >&2
  exit 1
fi
if [[ -z "${ORBIT_TEST_ELECTRON:-}" ]]; then
  # Install first so Electron's download progress cannot enter the path.
  node apps/desktop/node_modules/electron/install.js
  ORBIT_TEST_ELECTRON="$(node -p "require('./apps/desktop/node_modules/electron')")"
fi
export ORBIT_TEST_ELECTRON
test -x "$ORBIT_TEST_ELECTRON"

# The relay decides order and versions. The native engine opens the
# encrypted changes and updates the local collection. Build both from
# this checkout before testing how they behave together.
cargo test --release --locked --manifest-path packages/sync-engine/Cargo.toml --target-dir apps/sync/target
cargo run --release --locked --manifest-path apps/sync/Cargo.toml --example bindings -- --check
cargo test --release --locked --manifest-path apps/sync/Cargo.toml
cargo build --release --locked --manifest-path apps/sync/Cargo.toml
pnpm exec turbo run build --filter="@orbit/*"

# Run from the package directory so the coverage glob includes both
# public entry points and leaves the other hosts out of the denominator.
pnpm --filter @orbit/sync-client run coverage

# Multiple Electron windows, headless Chrome and the iOS build compete
# for the same Mac runner. Run files serially so a UI deadline measures
# the operation under test. Keep all real hosts and their existing limits.
node --test --test-concurrency=1 \
  apps/sync/test/*.test.ts \
  apps/api/test/{server,template-frame,browser-toggles,card-preview,media-addition}.test.ts \
  packages/study-sync/test/*.test.ts \
  apps/mobile/test/*.test.ts \
  packages/anki-core/test/*.test.ts \
  packages/anki-renderer/test/{study,browser,custom-study}.test.ts \
  packages/collection/test/native-sync*.test.ts \
  packages/collection/test/native-{answer-time,auto-advance,library,maintenance,note-operations}.test.ts \
  packages/collection/test/{card-distributions,study-sets,time-machine}.test.ts

# Repeat the desktop flows against the files that ship, including the
# native utility process. Browser-only variants already ran above.
pnpm --filter @orbit/desktop package:mac
ORBIT_TEST_PACKAGED="$PWD/apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit" \
  ORBIT_SYNC_BROWSER= node --test --test-concurrency=1 \
  apps/sync/test/{local-only,stalled-study,review-window,desktop-account}.test.ts

# These tests intentionally kill their writer at a specific SQLite
# boundary. Build those two executables separately from the apps above.
bash apps/sync/test/commit/run.sh
