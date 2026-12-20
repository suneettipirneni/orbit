# Orbit Sync on Cloudflare Workers

Private beta with self-service collection setup on Mac. Keep an independent backup.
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

## Start syncing in the app

1. On the device with the collection you want to sync, open **Settings → Account**
   on Mac or **+ → Orbit Sync** on iOS. Choose sign-in, then open the browser.
2. Verify the invited email address with the six-digit email code. Enter the
   separate device code shown in Orbit to approve this device. On iOS, return
   to Orbit and tap **I approved this device**.
3. Choose **Start syncing**. Orbit creates an encrypted copy and leaves the
   original local library intact. Keep Orbit open during upload. On iOS,
   close and reopen Orbit after setup to switch to the new copy.
4. Choose **Show QR code** on the device that created the collection. On
   iOS you can return to **+ → Orbit Sync → Pair another device** later.
   On the other device, open the same sync settings and choose **Scan QR code**.
   Check the server name before pairing. This installs a separate library,
   without merging or deleting the local one.

Treat the QR as a key. It contains the private snapshot secret and a
single-use invitation. The invitation expires 24 hours after issuance.
Closing the QR screen hides it. To disable access, pause the invitation
or claimed device in Account. For additional devices the original device
signs a new invitation and uses its device management grant. Keep that
device safe. Email sign-in alone cannot restore encryption keys.

## Accounts and isolation

One deployment supports many users on the same HTTPS hostname. Use one
stable origin for passkeys. Account creation grants no collection access.

```text
Browser / desktop  --> /api/*                 --> Accounts (one per host)
                                                    ^
                                                    | check session + grant
Device token       --> /c/<id>/v1/*           --> Collection (one per id)
                                                    |
                                                    +-- R2 <host>/c/<id>/...
```

The hosted endpoint derives the immutable user ID from the desktop session.
Each profile starts with a new random nonce. The server derives a collection
ID from the user ID and nonce, checks encrypted object digests, verifies
the grant signatures and publishes the enrollment once. Only the initial Mac
is approved automatically. Interrupted uploads can leave unreferenced R2
objects. If final publication is uncertain, the desktop retains its private
staging directory under .electron/enroll-* so the keys are recoverable.
Only the matching user can see the collection and approve its grants.
The invitation's approval follows the first device that successfully claims it.
Pausing, signing out of the approving session, or reaching its 30-day expiry
stops subsequent transfers. Local study stays available. Sign in again and
approve the device to deliver queued changes. The account service sees grant
hashes and device metadata. It cannot replace a lost decryption key.

Each collection has its own ordered writer. The directory is a shared dependency
for live authorization, including a recheck after long polls and object reads.
Load-test this path before increasing beta traffic. Watch the directory's
[Durable Object limits](https://developers.cloudflare.com/durable-objects/platform/limits/).
The signing secret is generated once in the directory's SQLite database.
The build generates initial SQL from the pinned Better Auth plugins. Future
schema changes require a migration for existing directories.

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
Run from the repo root. The CLI version must match wasm-bindgen in the root Cargo.lock.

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

## Deploy and invite

Set EMAIL_FROM and the allowed sender address in wrangler.jsonc to a mailbox
on a Cloudflare Email Sending domain. Set the Worker secret BETA_EMAILS to
the complete comma-separated list of invited addresses. The list is matched
exactly after trimming and lowercasing. Repeat the secret command to replace
it. Missing or empty configuration denies hosted enrollment. Removing an
address blocks account access, provisioning and future authorized transfers.
Local profiles remain usable. Unverified accounts from before the beta
require host review to avoid inheriting pre-verification credentials.

```sh
npx wrangler email sending enable YOUR_SENDING_SUBDOMAIN
npx wrangler secret put BETA_EMAILS
```

On Workers Free, also register each invited recipient with Cloudflare and
complete the destination verification if prompted. Check the [Email Sending
limits](https://developers.cloudflare.com/email-service/platform/limits/)
before expanding the beta. This does not require an inbound forwarding rule.

```sh
npx wrangler email routing addresses create INVITED_EMAIL
```

Run the optional Electron test after building the web workspace and installing
the desktop runtime with `ORBIT_SYNC_DESKTOP=1 npm test`. Miniflare captures
mail in memory without sending a real verification code.

From this directory, review [wrangler.jsonc](wrangler.jsonc). The examples use a
new private bucket called orbit-sync. If you change it, update both upload commands.

```sh
npx wrangler login
npx wrangler r2 bucket create orbit-sync
npm run build
npx wrangler deploy
```

## Optional manual enrollment

Use the deployed workers.dev hostname or a custom domain routed to this Worker.
Create an account at the root of that hostname, then copy the Account ID
from Account. Verify it with the intended owner directly. Email addresses
are unverified. From the repo root replace the example host, ID and collection
path. Close Anki first. Keep the same random collection ID through all steps.
Choose a new output directory for each enrollment. Keep the directory private.

```sh
host=orbit-sync.example.workers.dev
account=REPLACE_WITH_ACCOUNT_ID
id=$(openssl rand -hex 32)
prefix="$host/c/$id"
mkdir -p .orbit-data
node apps/sync/enroll.ts "/path/to/User 1/collection.anki2" .orbit-data/pair "https://$prefix/v1/changes"
node apps/sync/cloudflare/enrollment.ts .orbit-data/pair/relay .orbit-data/pair/enrollment.json "$account" "My collection"
cargo build --release --locked --manifest-path apps/sync/Cargo.toml
```

For the local uploader, set CLOUDFLARE_ACCOUNT_ID and supply AWS_ACCESS_KEY_ID
and AWS_SECRET_ACCESS_KEY from a bucket-scoped [R2 API token](https://developers.cloudflare.com/r2/api/s3/tokens/).
The Worker uses its bucket binding. Upload the encrypted seed first. After it
succeeds, publish the signed bootstrap and verify access with the owner CLI.

```sh
export AWS_REGION=auto
export AWS_ENDPOINT_URL_S3="https://$CLOUDFLARE_ACCOUNT_ID.r2.cloudflarestorage.com"
ORBIT_BLOB_URL="s3://orbit-sync/$prefix/seed" apps/sync/target/release/orbit-sync --publish-blobs .orbit-data/pair/relay
(cd apps/sync/cloudflare && npx wrangler r2 object put "orbit-sync/$prefix/enrollment.json" --file ../../../.orbit-data/pair/enrollment.json --remote)
node apps/sync/devices.ts .orbit-data/pair ids .orbit-data/pair/join.orbit
# The first authenticated request initializes the registry. Expect 401 until approved.
node apps/sync/devices.ts .orbit-data/pair list
```

Refresh the account page and match the printed IDs. Approve the Mac and
invitation before joining. Approve Device management only for owner commands,
then repeat the list command. Desktop Settings → Account uses the same origin.
On a paired iPhone use + → Orbit Sync → Account and devices to open Safari.
Repeat with a fresh ID and directory for each collection. Only this manual upload path needs operator access to R2.

Never upload the owner credentials, device files or collection keys. Follow
[Join from another device](../README.md#join-from-another-device) and
[Connect the apps](../README.md#connect-the-apps). Use the same hostname on every device.

## Operational boundaries

- Only fresh signed enrollments are supported. Existing unscoped /v1 URLs
  retain token-only access to the original separate demo collection. Signing
  in never converts those grants. Use the scoped URL above for new users.
- The first successful initialization copies the bootstrap into SQLite once. Replacing
  enrollment.json cannot rotate access. Deleting the Durable Object or reusing its
  bootstrap under another hostname can restore old grants and lose history.
- The native backup and retention commands cannot manage Durable Object state.
  There is no automatic R2 garbage collection. The service's databaseBytes counter
  measures logged hex payload lengths, including offloaded packets, rather than disk use.
- Local integration tests do not measure production latency, capacity or cost.
