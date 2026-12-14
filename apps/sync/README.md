# Self-host Orbit Sync

This experimental Rust service runs independently of the desktop app, AnkiWeb and Node.
One process serves one private collection. It stores encrypted change packets in SQLite.
Devices keep the working collection, its encryption key, and their pending operations.
Clients send changes immediately and use a 10-second long poll while idle.

Use **disposable replicas**. This build exercises the protocol with a common seed. It does
not yet enroll existing profiles, transfer attachments, or support account recovery.

## Start a pair

From the Orbit repository root, install the [build prerequisites](../../docs/source-build.md).
Generate two test profiles locally. The final argument is the URL both devices will use.
Omit it for `http://127.0.0.1:4181/v1/changes` on one Mac and its simulator.

```sh
pnpm install --frozen-lockfile
pnpm build
mkdir -p .orbit-data
node apps/sync/setup.ts .orbit-data/pair https://sync.example.org/v1/changes
```

The setup command requires a new directory. It creates a three-card sample deck and independent
random values for relay authorization and AES-256-GCM encryption. Treat the entire directory as
private. **Only copy `pair/relay` to the host.** Each device directory contains the collection
and `orbit-sync.json` with both secrets. Never publish these files. Start with copies made at
the same point so the original Anki IDs and scheduling state agree.

## Run the Rust server

Copy `apps/sync` to the host, or build a binary for its OS and CPU. These commands assume a
Rust toolchain, a C compiler for bundled SQLite, and a private directory containing `token`
from setup. Run as a dedicated user with read/write access to that directory.

```sh
cd apps/sync
cargo build --release --locked
./target/release/orbit-sync /path/to/pair/relay
```

By default the service listens at `127.0.0.1:4181`. Check it with
`curl -i http://127.0.0.1:4181/healthz` and expect HTTP 204. For a remote device put the
listener behind a TLS reverse proxy. For example, a Caddy site can use this configuration.

```caddyfile
sync.example.org {
    reverse_proxy 127.0.0.1:4181
}
```

Forward the Authorization header. Allow at least 15 seconds per request. Keep the cleartext
listener private. `ORBIT_BIND` changes the listen address. Run separate processes with distinct
directories, ports and credentials for independent collections. A new relay can also be
provisioned with a `token` file containing 32 random bytes as 64 lowercase hexadecimal
characters. Use the same token in each device configuration.

### Container option

From `apps/sync`, build the included image. The example overrides the image user to the
unprivileged user who owns the relay directory. Mount the whole directory to persist SQLite
and its write-ahead log. Publish only to loopback on the host.

```sh
docker build -t orbit-sync .
docker run -d --name orbit-sync --restart unless-stopped \
  --user "$(id -u):$(id -g)" -p 127.0.0.1:4181:4181 \
  -v /absolute/path/to/pair/relay:/data orbit-sync
```

Stop the service before copying the complete directory for backup. Keep the original seed
and key separately. The relay alone cannot reconstruct a collection. Restoring an older
stream will cause devices ahead of its cursor to stop syncing. Preserve all device copies
and recover the latest stream before resuming. The log currently grows without compaction.

## Connect the apps

Run from the repository root. For two local clients, use separate terminals and open the
printed workspace URL in each case. Both use the same React provider as the desktop workspace.

```sh
ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/pair/mac/User 1" node apps/api/src/start.ts
ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/pair/phone" node apps/api/src/start.ts
```

Alternatively open the Mac copy in Electron.

```sh
ORBIT_DATA_DIR="$PWD/.orbit-data/pair/mac" pnpm --filter @orbit/desktop start
```

For [iOS](../mobile/README.md), use a local Debug build. With the app stopped, copy the
`phone` directory as `Documents/Orbit Replica` in the app sandbox. The Debug build selects
this separate folder when it contains `orbit-sync.json`. The ordinary application support
collection stays untouched. The Release build ignores this Debug shortcut. A physical device
needs an HTTPS host reachable from the phone. Open a replica in just one process at a time.

Create a deck, edit a note or grade a card. Stop the server and keep studying. Restart the
server and observe the other device catch up. On Mac, Sync shows the cursor, pending count and
conflicts. Anki account sync is disabled for linked replicas. Use a separate local profile
for AnkiWeb or collection replacement.

## Protocol and limits

- `POST /v1/changes` accepts a bearer token and JSON `{cursor, packets, wait}`. Each packet has
  a random 96-bit hex ID and a hex sealed body. The response contains `head` and ordered
  `changes` with a cursor for each ID and body. Repeated IDs with the same bytes are safe.
  A conflicting ID or cursor beyond the head yields HTTP 409. A transaction assigns contiguous
  cursors and wakes waiting readers after commit. Polling is optional.
- Maximum 64 operations per request, 8 MiB request body, 32 simultaneous authenticated
  requests. Pages target 256 KiB. Large indivisible imports can exceed the cap and stall
  upload. Keep experiments small. The prototype trusts the relay's ordering and all paired
  devices. A shared bearer token has no per-device revocation. Key rotation, signed device
  membership, quotas, compaction and independent security review remain outstanding.
- Replication covers captured schema-18 rows including cards, notes, revlog, decks, tags,
  note types and deck presets. Concurrent edits to different note fields can merge. Conflicting
  operations are retained as encrypted alternatives. Use the native `OrbitSync` action
  `conflicts` to inspect the latest 50. There is no interactive resolution flow yet.
  A remote apply clears the native undo stack. Local scheduling preferences, media,
  study sets, Time Machine and edits outside native Anki transactions are outside coverage.
- Local grade acceptance requires a committed native transaction. The long poll, retry and
  foreground lifecycle run in the [JavaScript client](../../packages/sync-client/README.md).
  The relay sees sizes, timing, opaque operation IDs and order. Local profile files remain
  readable by their owner.

## Verify

```sh
pnpm --filter @orbit/sync-client test
pnpm --filter @orbit/sync-server test
ORBIT_SYNC_BROWSER=1 node --test apps/sync/test/*.test.ts
ORBIT_SYNC_SIMULATOR="$SIMULATOR_UDID" node --test apps/sync/test/ios.test.ts
node apps/sync/benchmark.ts
```

The optional browser test needs Chrome and the built web app. Set `ORBIT_SYNC_SIMULATOR` to
an available simulator UDID for a Mac edit and iOS grade round trip. This test runs the
[mobile engine suite](../mobile/README.md) and uses a one-use loopback URL to deliver a
temporary seed to the simulator. The benchmark measures native
grade and undo only, using a temporary 500-deck, 100,000-card collection.
