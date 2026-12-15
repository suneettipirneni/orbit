# Orbit Sync on Cloudflare Workers

Experimental deployment for a **fresh test collection**. Keep an independent backup.
You can also [run the native Rust relay](../README.md) or use Orbit offline.

```text
Worker deployment
  HTTP router --> Collection Durable Object
                    |  TypeScript calls Rust/Wasm in memory
                    |
                    +--> SQLite   grants, versions and ordered changes
                    +--> R2       encrypted seeds and large packets
```

The [build](build.sh) bundles the Rust module with the Worker. The
[version resolver](src/versions.ts) loads it when the runtime starts.
A grade reads the current card version, calls Rust and records the result
in one SQLite transaction. If a second device submits a competing grade,
its transaction sees the first decision. Only the data needs to survive
a restart. The runtime can load the code again from the deployment.

One Worker can serve many collections. Give each a distinct, stable HTTPS hostname.
All devices for that hostname reach one SQLite writer. Different collections can
progress independently. One very busy collection still shares one writer and its
[Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/limits/).
No container, mounted disk or always-on process is required.

[The log](src/log.ts) stores packets smaller than 32 KiB inline. Larger packets go
to R2 before the transaction publishes their digest. The transaction checks the
device again, handles retries, applies the same [Rust policies](../src/policies.rs)
as the native relay and assigns each accepted packet a position. A failed write can
leave an unreferenced R2 object. Keep the bucket private and disable expiry on these
prefixes. Removing referenced objects breaks replay.

Only waiting requests live in memory. A new change wakes readers on that stream.
If a poll disconnects, the device reconnects with its last saved cursor. A cold
start reads the existing grants and history from SQLite, preserving revocations.

## Build and test locally

Use Node 24.22 or newer, pnpm, stable Rust and the repo's native build prerequisites.
Run from the repo root. The CLI version must match wasm-bindgen in ../Cargo.lock.

```sh
pnpm install --frozen-lockfile
pnpm --filter @orbit/anki-core build
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.127 --locked
cd apps/sync/cloudflare
npm ci
npm test
```

The nested npm package keeps Wrangler out of the app dependencies. Tests build
Wasm, check types, bundle with Wrangler in dry-run mode and exercise disposable
SQLite and R2 storage in Miniflare. No Cloudflare credentials are needed.

## Deploy and enroll

From this directory, review [wrangler.jsonc](wrangler.jsonc). The examples use a
new private bucket called orbit-sync. If you change it, update both upload commands.

```sh
npx wrangler login
npx wrangler r2 bucket create orbit-sync
npm run build
npx wrangler deploy
```

Use the deployed workers.dev hostname or a custom domain routed to this Worker.
From the repo root, replace the example host and collection path. Close Anki first.
Choose a new output directory for each enrollment. Keep the directory private.

```sh
host=orbit-sync.example.workers.dev
mkdir -p .orbit-data
node apps/sync/enroll.ts "/path/to/User 1/collection.anki2" .orbit-data/pair "https://$host/v1/changes"
node apps/sync/cloudflare/enrollment.ts .orbit-data/pair/relay .orbit-data/pair/enrollment.json
cargo build --release --locked --manifest-path apps/sync/Cargo.toml
```

For the local uploader, set CLOUDFLARE_ACCOUNT_ID and supply AWS_ACCESS_KEY_ID
and AWS_SECRET_ACCESS_KEY from a bucket-scoped [R2 API token](https://developers.cloudflare.com/r2/api/s3/tokens/).
The Worker uses its bucket binding. Upload the encrypted seed first. After it
succeeds, publish the signed bootstrap and verify access with the owner CLI.

```sh
export AWS_REGION=auto
export AWS_ENDPOINT_URL_S3="https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com"
ORBIT_BLOB_URL="s3://orbit-sync/$host/seed" apps/sync/target/release/orbit-sync --publish-blobs .orbit-data/pair/relay
(cd apps/sync/cloudflare && npx wrangler r2 object put "orbit-sync/$host/enrollment.json" --file ../../../.orbit-data/pair/enrollment.json --remote)
node apps/sync/devices.ts .orbit-data/pair list
```

Never upload the owner credentials, device files or collection keys. Follow
[Join from another device](../README.md#join-from-another-device) and
[Connect the apps](../README.md#connect-the-apps). Use the same hostname on every device.

## Operational boundaries

- Only fresh signed enrollments are supported. Existing relay migration, account-bound
  collections and Better Auth are outside this deployment.
- The first successful initialization copies the bootstrap into SQLite once. Replacing
  enrollment.json cannot rotate access. Deleting the Durable Object or reusing its
  bootstrap under another hostname can restore old grants and lose history.
- The native backup and retention commands cannot manage Durable Object state.
  There is no automatic R2 garbage collection. The service's databaseBytes counter
  measures logged hex payload lengths, including offloaded packets, rather than disk use.
- Local integration tests do not measure production latency, capacity or cost.
