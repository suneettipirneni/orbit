# Orbit Sync accounts

Use one account page for multiple users and collections on a self-hosted server.
Each collection keeps its own Rust process, URL, grants, encrypted log and media.
The host links each collection to one account. The user signs in to approve
devices, invitations and management access individually. Signing up alone grants
no access to any collection.

The Mac, web workspace and iOS app keep their existing paired profiles.
They never receive the browser cookie. The account service never receives
the profile key, invitation secret, owner token or card contents. Local profiles
and the private workspace API still belong to the operating system user.
Signing out cannot lock a downloaded profile or erase its offline edits.

## Sign in with a passkey

Open the account server in your browser. Choose **Create an account**, enter
your name and email, then choose **Create a passkey**. Return with **Sign in
with a passkey**. Existing password users can choose **Use a password** and
add a passkey from **Account**. Email is unverified and cannot recover an account.

Keep a second passkey or use a credential manager that works across devices.
A passkey-only account must retain at least one key. To add, rename or remove
a key, use a browser session less than an hour old. Signing out and back in
starts a new session. The [Better Auth passkey plugin](https://better-auth.com/docs/plugins/passkey)
requires a discoverable credential and user verification in this configuration.
Choose a stable hostname before registration. Use HTTPS for remote hosts and
`localhost` for the HTTP development example.

## Desktop preferences

1. Open **Settings → Account** in Orbit. Local study and transfers on an
   unbound relay work without signing in. On an already paired Mac, **Sync now**,
   **Pause sync** and **Resume sync** control transfers for the current profile.
   Pausing survives a restart. A transfer already in progress can still finish.
2. Enter the account server origin, such as `http://localhost:4182`, then
   choose **Sign in or create account** and **Continue in browser**. Check the
   host and email, enter the eight-character code from your own Mac and approve.
   Return to Account within five minutes. Only the account server handles passkeys.
3. Compare **Device ID** with the row marked **This Mac**. Choose **Approve**
   to allow sync. **Pause** on a device row withdraws server access for that
   device. Choose the pencil to save a recognizable name. Last contact reflects
   relay activity and may lag a transfer. **Refresh** checks for new devices.
4. **Sign out** ends the desktop session and pauses grants approved by that
   session. The browser has its own independent session. Open **Manage passkeys**
   to manage credentials or sign out everywhere in the browser.

[Better Auth device authorization](https://better-auth.com/docs/plugins/device-authorization)
gives Orbit a separate session. Electron stores it per profile using OS-backed
encryption, with a memory-only fallback. The workspace receives the short code
and account details. The session token stays in the main process. Signing in
does not upload or enroll an existing local collection. The host must still
bind the relay and devices must be paired.

## Run a local example

Use Node 24, pnpm 12 and Rust. Run these commands from the repository
root after [building Orbit](../../../docs/source-build.md). Use disposable
data first. This example keeps the account database outside the relay folder.

```sh
pnpm install --frozen-lockfile
pnpm --filter @orbit/sync-server build
cargo build --locked --manifest-path apps/sync/Cargo.toml
mkdir -p .orbit-data
node apps/sync/setup.ts .orbit-data/example
export BETTER_AUTH_SECRET="$(openssl rand -hex 32)"
node apps/sync/accounts.ts serve .orbit-data/accounts.sqlite
```

Open [Orbit Sync](http://localhost:4182), choose **Create an account** and
copy the Account ID. The service uses [Better Auth with SQLite](https://better-auth.com/docs/adapters/sqlite)
and runs migrations on startup. Save the secret securely for subsequent starts.
In a second terminal, substitute that exact ID and run the following.

```sh
node apps/sync/accounts.ts bind .orbit-data/accounts.sqlite .orbit-data/example/relay ACCOUNT_ID "Study collection"
ORBIT_ACCOUNTS_DB="$PWD/.orbit-data/accounts.sqlite" apps/sync/target/debug/orbit-sync .orbit-data/example/relay
```

Choose **Refresh** in the account page. Compare the IDs on the originating
Mac before you approve access. This command works offline.

```sh
node apps/sync/devices.ts .orbit-data/example ids
```

Approve **Desktop** for the Mac copy. In this sample the second grant,
**iPhone or iPad**, belongs to the disposable phone profile. Approve it to
[connect both copies](../README.md#connect-the-apps). For a browser workspace
use the following command in another terminal.

```sh
ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/example/mac/User 1" node apps/api/src/start.ts
```

Try **Pause**, save a grade locally, then approve the same device and choose
**Retry sync**. A pending long poll may take up to ten seconds to return.
The account page shows permission to sync. It cannot tell whether a device
is connected or has uploaded its last change.

## Use an enrolled collection

1. Follow [enrollment](../README.md#start-from-an-existing-collection). Copy
   only the relay directory to the host. For existing per-device relays,
   back up the relay and stop it before binding. Legacy token-only relays
   cannot be linked. Unbound relays continue to work independently.
2. Verify the Account ID with the intended owner through a trusted channel.
   Email addresses are unverified. Run the host-side `bind` command above
   with the actual relay directory. The binding is persistent and cannot be
   reassigned to a different user. Restart the updated relay with
   `ORBIT_ACCOUNTS_DB`. Use distinct ports or origins for separate relays.
3. On the original Mac, check the IDs without sending any secrets to the host.
   Use `node apps/sync/devices.ts .orbit-data/pair ids .orbit-data/pair/join.orbit`.
   Approve **Device management** only when using the owner commands. Approve
   the matching invitation just before [joining](../README.md#join-from-another-device).
   Approval follows the first device that claims the invitation. Protect the file
   until you remove it. **Pause** can stop further transfers but cannot undo a claim.
4. New invitations also need approval. After signing out or reaching the fixed
   30-day account session expiry, sign in again and approve the devices you
   recognize. **Sign out everywhere** invalidates all browser and desktop sessions for this
   account. Clearing browser storage alone leaves server sessions in place.
   A grant that separately expired from inactivity still needs the
   [owner's resume command](../README.md#manage-device-access). A revoked
   device cannot be reactivated from the account page.

## Host and recovery boundaries

- Keep the account service and relays on the same trusted host with local
  SQLite storage. The account service needs access to the grant registries.
  Each relay opens the shared account database read-only. All relay
  processes therefore need to be trusted with account data. Avoid giving
  untrusted tenants shell access to the host or mounting this database
  in a tenant-controlled process.
- The page listens on loopback on `ORBIT_ACCOUNT_PORT` (default 4182).
  For remote use, set `BETTER_AUTH_URL` to a dedicated HTTPS origin, preserve
  the public Host, Origin, X-Orbit-Desktop and Authorization headers and overwrite X-Real-IP with the peer
  address at the trusted proxy. Forward cookies only to the account service.
  Keep the local study API private. Limit account registration at the
  proxy if needed. This experiment has no email verification or password
  recovery service.
- Use private file permissions and protect the account database, its WAL
  and the secret. [Relay backups](../README.md#back-up-a-running-server) retain
  the binding, but exclude the account database. Keep a separate consistent
  SQLite backup. Before bringing a restored account database online, invalidate
  old sessions and approvals with `PRAGMA foreign_keys=ON; DELETE FROM session;`
  on the stopped, restored database. If a relay moved, rerun `bind` with the
  same account ID and the restored directory. Retire the old copy. Never run a
  bound collection on an older binary that ignores the binding.
- The [registry](registry.ts) scopes each approval to the collection, grant and
  approving session. The [relay](../src/access/account.rs) checks the live
  session and grant before handling a request and again before using the data.
  Completed transfers cannot be recalled. [Integration tests](../test/accounts.test.ts)
  exercise cross-account denial, session expiry, offline work, pairing and revocation.
