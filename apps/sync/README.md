# Self-host Orbit Sync

**Sync is optional.** For a [local collection](../../README.md#use-orbit-without-sync),
skip this guide. The app can store decks, media, edits and study progress on one device
without provisioning a server or credentials. Keep a backup of that device's collection.

For a container-free deployment, see [Cloudflare Workers, Durable Objects and R2](cloudflare/README.md).

The experimental native Rust service runs independently of the desktop app, AnkiWeb and Node.
One process serves one private collection. It stores encrypted changes and makes
version decisions in SQLite.

The [engine library](../../packages/sync-engine/README.md) owns the ordered log,
version comparisons and retry behavior. This app owns the [record schema](src/schema.rs), [Orbit policy registry](src/policies.rs),
[HTTP routes](src/http.rs), access control, deployment settings and backup tools.
The native collection owner translates actual edits into opaque claims before upload.

Devices keep the working collection, its encryption key, and their pending operations.
Clients send changes immediately and use a 10-second long poll while idle.

Use **test copies**. Keep the original and a separate backup. The initial encrypted
snapshot can include cards, review history and media. After pairing, attachments have
their own transfer queue so a large file cannot hold up an answer.
New enrollments support [per-device access](#manage-device-access). Keep the owner file safe. There is no account recovery.

## Back up a collection for Anki

Orbit's collection backups and full collection exports keep the local study state,
including grades that are still waiting for the relay. Exports can include media.
These archives contain readable study content. Store them privately.

New archives omit Orbit's pending upload queue, private study sets, device receipts
and conflict history. Keep the original profile and its keys to continue syncing.
Use the [server backup procedure](#back-up-a-running-server) to protect the relay.

**Earlier experimental builds** could include private sync tables in native
backups. Existing archives have not been rewritten. Keep them private and create
a fresh export from the current collection before sharing.

## Add user accounts

For multiple users on a trusted host, [set up Orbit Sync accounts](accounts/README.md).
Use **Settings → Account** on desktop or the account page in a browser to sign in with a passkey, rename devices and approve or pause access.
The host binds each relay to one account ID. A bound relay requires both a live approval
and the original grant. For this mode, bind before exposing the relay and start it with
`ORBIT_ACCOUNTS_DB`. The standalone examples below use only device grants.

## Upgrade a linked collection

Back up the profiles and the relay together. When possible, let every old device
finish uploading and downloading first. Upgrade the Rust server, then update each
app in place. Keep the original profile and its local queue, especially on devices
returning from a long absence. Re-pairing a new copy cannot recover unsent edits.

A fresh server accepts collection protocols 2 through 6. An existing collection
keeps its previous minimum. Each [new log entry](test/protocol-upgrade.test.ts)
raises that minimum to the writer's version. Once a protocol 6 writer adds an
entry, every device needs protocol 6 to read or upload collection changes. This includes staged
fragments and retained conflicts. A poll, duplicate receipt or failed transaction
doesn't make the switch. The minimum survives restart in `stream.sqlite`. Keep
the upgraded server in place. Older servers cannot enforce this minimum.
Attachment transfers keep their own protocol.

Protocol 4 added [automatic unburying](test/writer-queue.test.ts). When two
devices wake offline, both can restore a card and the next grade still uses
the original schedule version. The relay sees the type of operation, a
pseudonymous schedule identifier and a version. Card contents, queue values
and grades stay encrypted. A late timer cannot reverse a newer suspension
or grade.

Protocol 5 protects [field order](test/field-layout.test.ts). An edit made
against the old order cannot silently overwrite the wrong field. The relay
can tell which operations use the same layout and when that layout changes.
Its identifiers are opaque. Field names and Anki field IDs stay inside the
encrypted payload. A rejected edit can be compared locally. Whole-note
restore is disabled if the layout no longer matches. [Older unsent edits](test/field-compatibility.test.ts)
carry no layout claim. After a protected reorder, readers keep those edits
for comparison instead of guessing their destination.

Protocol 6 protects [scheduling presets](test/writer-preset.test.ts) even when
an edit changes no cards. The server orders edits by opaque preset ID and
checks [deck assignments before removal](test/preset-membership.test.ts).
It can see that two writes refer to the same resource and that one depends
on another. Preset names, settings, deck IDs and schedules remain encrypted.
[Older queued assignments](test/preset-compatibility.test.ts) lack those
claims. Devices check the decrypted references before applying them. They
retain a conflicting operation if it would leave a deck without its preset.

Upgrade the relay first even if it already supports protocol 5. Current clients
send a checkpoint with each collection and media exchange. Earlier strict relays reject
that JSON field with HTTP 422. Orbit asks for a server update and keeps the
queue. The first launch builds fingerprints from existing receipts on each
device and from the ordered log on the server. Older clients can still use
the new relay within the protocol limits above, but cannot detect a rewritten
log of the same length. Upgrade every device for that protection.

If Orbit says to update the server, local study still works. Update the server,
then choose **Retry sync** or wait for the next automatic check. If Orbit says to
update the app, install the compatible build and reopen the same profile.
Earlier builds may show only an offline indicator. A returning device can
[retry a queued protocol 2 grade](test/review-format.test.ts) after upgrading,
even when a newer answer already won on the server.

For much older builds with unversioned writes, finish syncing with the matching
builds before upgrading. Current servers reject new unversioned submissions.
Current builds replay old tag
history. Older clients cannot read per-tag writes, and older servers reject them.
New grades and their undos carry an encrypted replay marker. Grades, undos
and restores can also [omit unchanged deck descriptions](test/compact-review.test.ts).
Ordinary grades and undos now use the smaller [packed review format](test/review-format.test.ts).
Older clients stop at the first packet with an unfamiliar marker. Upgrade all
clients together before grading. Current builds can replay the earlier JSON
formats and keep their existing outbox bytes on retry. Existing recorded
conflicts retain their original decisions. Simple deck creation, removal and moves into
a deck use version 3 write headers. Operations that also change a field layout
or preset use a later header with the same deck checks. Update the server and
all linked clients before making these changes. Old readers cannot apply
the new header. A mixed fleet can still submit earlier writes without the
deck checks. New note creations, deletions and GUID changes also carry an
encrypted identity marker. Older clients stop at this marker. Drain old
outboxes first because earlier writes lack the extra identity check.

## Roll back to a local copy after studying in Orbit

If you decide to leave a paired desktop profile, preserve the reviews and
edits you made since enrollment. Opening the original Anki profile alone
would hide that newer work. This command makes a separate signed-out copy
of what is visible on this device. It never contacts either server.

1. Keep independent backups of the original Anki profile and the entire
   paired profile. If other devices have changes you want to include, sync
   those first. Finish receiving files and saving new attachments. Quit Orbit.
2. Choose a new data root outside the paired profile. Allow room for several
   temporary database copies and the attachment library. After building the
   workspace, run the following from the checkout.

   ```sh
   node apps/sync/rollback.ts ".orbit-data/pair/mac/User 1" .orbit-data/rollback
   ```

3. Open the new `.orbit-data/rollback/User 1` profile locally. For example,
   start the web workspace API with the new path.

   ```sh
   ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/rollback/User 1" node apps/api/src/start.ts
   ```

4. Check the most recent grades, notes, decks, study sets and attachments.
   Keep the paired copy. Only it retains the original queue, retry receipts,
   conflict alternatives, deleted sets and private history. The printed
   counts describe recorded work on this device. They cannot tell you about
   changes still on other devices. If a check fails, keep both originals and
   retry with a new destination after resolving the error.

The local copy includes active study sets in a separate Orbit sidecar.
Keep that file with the database. Neither the Orbit link nor Anki credentials
travel with it. If you later want to resume Anki, download the old remote
into a **separate** profile first. [Compare the copies](#compare-two-existing-libraries),
reconcile differences and back up both before choosing which collection
should replace the other. The fork requires a full sync decision. Uploading
can overwrite remote changes and downloading can overwrite local work.

## Compare two existing libraries

Use this once if you studied independently on two devices before pairing.
Already paired devices catch up automatically when they reconnect.
Build the workspace as described [below](#start-from-an-existing-collection),
back up both profiles, and quit both apps. Put both unlinked schema-18 profiles
on the same machine with their media and study files. The comparison is a local
command. It reads both originals through SQLite backups and contacts no server.

```sh
first="/path/to/Mac/collection.anki2"
second="/path/to/Other/collection.anki2"
node apps/sync/compare.ts "$first" "$second" --ids
```

The first profile is the proposed starting point. Reverse the paths to try the
other direction. Choose the one whose existing schedules, edits, presets and
study sets you want to keep. The JSON report omits note text and filenames.
Omit `--ids` to hide the second profile's eligible note IDs too.

- `same`, `changed`, `firstOnly` and `secondOnly` describe each library.
  Notes match by GUID and cards by GUID plus template position. Local row
  numbers can differ. Changed layouts and duplicate identities can leave cards
  and grades uncertain. Reviews count actual answers. A shared timestamp alone
  cannot establish that two grades are the same.
- `eligible` counts new notes from the second profile and their cards and grades.
  `excluded` explains why some second-only notes stay behind, including identical
  fields under a different GUID or a reused review timestamp. Edits and extra
  grades on matched notes stay in their original profiles for manual review.
- `selected` defaults to all eligible notes. To take a subset, supply `--only`
  with comma-separated IDs from `eligibleNoteIds`. Check the notes in the
  second profile before continuing. Missing or conflicting references under
  `packageMedia` block export of the selection. Repair them or narrow the list.

```sh
ids="1710000000001,1710000000002" # replace with the IDs you reviewed
node apps/sync/compare.ts "$first" "$second" --only "$ids" --ids
token="paste the token from this last preview"
node apps/sync/compare.ts "$first" "$second" --only "$ids" --export-unique "$token" ./reviewed.apkg
```

For all eligible notes omit `--only "$ids"` from both commands. Export repeats
the comparison and checks the token against both snapshots, portable study
sets, media and selected IDs. If anything changed, review a fresh preview.
Use a new filename outside both media directories. **The APKG is unencrypted.**
Keep it private. It includes sibling cards, scheduling, history, deck structure
and referenced media. The second profile's study sets and custom presets stay behind.

For custom card styles, keep local filenames flat and underscore-prefixed.
Orbit follows static CSS references such as `@import "_theme.css"` and
`url(_font.woff)`. A paired import gives each file a name based on its
contents, starting with the fonts and images. Two decks can then use the
same original filename for different images. Check any filenames assembled
by JavaScript separately, since the importer cannot infer those references.

Keep the referenced UTF-8 stylesheets within 16 MiB total. Paired imports
reject circular references and chains deeper than 32 stylesheets. Break a
cycle by moving shared rules into a separate file that imports neither parent.

[Enroll the first profile](#start-from-an-existing-collection), then import the
package into the **new copy** before studying there. Enable scheduling, disable
deck presets and note type merging, and set both note and note type updates to
**Never**. Check the import report and review counts. Keep both originals until
you have verified the result on the paired devices.

## Recover a file removed on another device

A device can remove a file while another device is offline editing a note
that uses it. When the deletion arrives, open the affected note and choose
**Saved versions** in that field. If this device retained the earlier bytes,
choose **Use earlier version**, check the draft, and save the note. Orbit
makes a separate file, so other notes keep their existing references.
Recovery works while sync is paused.

An ordinary removal appears in that file's history only. The global
attachment conflict list covers competing changes. Earlier installations
did not record ordinary removals, and a device that never received the
original bytes may have no local copy to offer.

## Migrate a closed Anki profile to Orbit

This opt-in desktop command creates a separate Orbit profile. The original
profile keeps its Anki account and settings. Build the workspace as described
[below](#start-from-an-existing-collection). Use an unpaired schema-18 profile
with regular files and no symlinks. Allow room for the full backup, temporary
copies, the new profile and encrypted objects.

**Choose which state to migrate.** For a final Anki sync, open the original
profile in Orbit, finish sync and media transfers, and resolve any full upload
or download choice in the existing dialog. Quit the app and keep other devices
offline until cutover. Use `--after-sync` with the signed-in profile. The command
checks the saved timestamps, Anki server status and local media journal again
at cutover. It never uploads to Anki or resolves a full-sync choice for you.

For a local profile or an intentional offline fork, replace `--after-sync`
with `--use-local`. This skips the network check. Changes that exist only on
the old remote or another device will be absent. Both modes use the files
already on this desktop. Neither checks for media available only on the remote.

### Prepare and review

Keep the migration directory private and outside the profile. Choose a new
directory under an existing parent.

```sh
mkdir -p .orbit-data
node apps/sync/migrate.ts prepare "/path/to/User 1" .orbit-data/migration https://sync.example.org/v1/changes --after-sync
```

Review the counts for cards, notes, reviews, decks, active study sets, files
and bytes. `unsent` counts portable rows marked dirty by Anki, including
deletions. `unsentMedia` counts queued or untracked attachment differences.
These are local indicators. One edit can touch multiple rows. The verifier
compares normalized study records, including all reviews, scheduler settings
and set membership. It also decrypts each staged object locally and compares
it with the desktop copy. No private database goes to the relay.

- `backup/` holds the original profile directory, including local side stores
  and any saved credentials inside it. Preserve it off the host. Parent-level
  preferences and OS credentials need their own backup. To restore, copy the
  entire backup into a fresh profile directory with the app closed. Keep any
  newer work and check account settings before reconnecting.
- `candidate/` is private until cutover. Never open or deploy it.
- `request.json` records your choice. `verified.json` records the reviewed
  inventory and the seal identifying the exact staged enrollment.

### Resume or commit

After interruption, resume from the last complete directory. A partially
copied phase starts over. A completed enrollment keeps its keys and invitation.
A force quit can leave private `.work-*` directories. Keep the whole migration
root protected. If the original changed, make a fresh migration in a new root.

```sh
node apps/sync/migrate.ts resume .orbit-data/migration
```

When the inventory is correct, replace `SEAL` with the printed 64-character
value. Commit rechecks the backup, source and staged copy, then renames the
verified directory to `pair/`. If `pair/` already exists, keep that copy.
The last rename completed even if the terminal closed before reporting success.

```sh
node apps/sync/migrate.ts commit .orbit-data/migration SEAL
```

Follow the [connection instructions](#connect-the-apps) using
`.orbit-data/migration/pair` as your pairing directory. Copy **only**
`pair/relay` to the host. Open the new Mac profile explicitly and stop
studying in the original. The migration leaves the original profile unchanged,
so reopening it can restart its old Anki jobs. For a later reversal, follow
[rollback](#roll-back-to-a-local-copy-after-studying-in-orbit) to preserve
changes made since enrollment.

## Start from an existing collection

Install the [build prerequisites](../../docs/source-build.md), then run
`pnpm install --frozen-lockfile` and `pnpm build` from the repository root.
Choose a single source of truth and quit the apps using it. If you use AnkiWeb, finish
any desired sync first. The following command creates a fork. It leaves the old profile
and the remote account alone. Subsequent edits in the original do not reach the fork.

```sh
mkdir -p .orbit-data
node apps/sync/enroll.ts "/path/to/User 1/collection.anki2" .orbit-data/pair https://sync.example.org/v1/changes
```

Use `http://127.0.0.1:4181/v1/changes` for testing on one Mac with an iOS simulator.
The output directory must be new. Check the printed note, card, review and media counts.
Setup accepts an unlinked schema-18 database and regular files in its sibling
`collection.media` folder. It rejects extension tables, views, triggers and symlinks.
It keeps scheduling inputs, deck covers, saved searches and flag labels. If a matching
`collection.anki2.<creation time>.study.sqlite` exists, setup reads only set IDs,
names and card references from it. Approvals, Time Machine and recent unsuspensions
stay on the source device. All regular media files are included, even unreferenced ones,
apart from Finder metadata and the media trash.

- Keep `pair/mac` local. Open it with the [Mac or web commands below](#connect-the-apps).
- Copy **only** `pair/relay` to the host. Include `access.sqlite` and the entire `objects` folder.
  Start the [Rust server](#run-the-rust-server) before pairing other devices.
- Protect `pair/owner.json` separately. It contains the administrator credential and seed secret.
  Keep a private backup off the host, separate from the enrolled Mac.
- Transfer `pair/join.orbit` privately. **The first device to claim this file can read
  and change the collection.** The first invitation lasts 24 hours from initial server
  startup. Delete it after installation. Keep all invitations out of shared storage.

### Optional cloud storage for encrypted objects

The [server schema](src/schema.rs) declares `SEED` for immutable pairing
files and `ATTACHMENTS` for ordered media history. The core handles digest
checks, publication, inventory, offloading and replay. Orbit supplies the
authenticated routes and storage credentials. These declarations are
server settings. Devices keep using the same encrypted wire format.

By default the relay reads pairing snapshots and initial attachments from
`objects/`. To serve these immutable blobs from a private bucket, use a
dedicated prefix for each relay. Only the relay and publisher need provider
credentials. Devices keep using their existing relay URL and device grants.

| Provider             | Example `ORBIT_BLOB_URL`  | Host settings                                                                                         |
| -------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------- |
| Amazon S3            | `s3://my-bucket/orbit`    | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` for temporary keys |
| S3-compatible        | `s3://my-bucket/orbit`    | Same settings plus `AWS_ENDPOINT_URL_S3` pointing at the provider's HTTPS endpoint                    |
| Google Cloud Storage | `gs://my-bucket/orbit`    | `GOOGLE_SERVICE_ACCOUNT_PATH` pointing to a private service account file                              |
| Azure Blob Storage   | `az://my-container/orbit` | `AZURE_STORAGE_ACCOUNT_NAME` and `AZURE_STORAGE_ACCOUNT_KEY`                                          |

From `apps/sync`, configure the credentials in the service environment.
Use a writer for publication and a read-only identity when serving.

```sh
export ORBIT_BLOB_URL=s3://my-bucket/orbit
./target/release/orbit-sync --publish-blobs /path/to/pair/relay
./target/release/orbit-sync /path/to/pair/relay
```

Publish before switching readers and repeat after adding a new snapshot.
The publisher verifies each local digest and uploads the sealed bytes at
that digest. It reads each upload back and checks the digest before updating
the inventory. Budget for one GET per PUT and any provider transfer charges.
A failed check leaves the previous inventory intact. Running it again writes the same keys and may create new
versions in a versioned bucket. The relay checks each downloaded digest
before returning the bytes. A configured bucket is required for those reads.
For seed-only publication, unset `ORBIT_BLOB_URL` and restart to serve
the local files again. If you also [offloaded media](#offload-attachment-history),
restore a complete backup before switching to local storage.

Keep `blob-inventory.sha256` in the relay directory. Each successful
publication records the encrypted object IDs there. One publisher at a
time can hold the lock on `blob-inventory.sha256.lock`. Leave that empty file
in place. The OS releases the lock when the publisher exits, even after a
crash. This coordinates processes sharing one relay directory. After upgrading an older cloud deployment or restoring a
backup, run `--publish-blobs` once with the complete local seed before
using cloud backups. The relay cannot infer the set from encrypted
manifests or unrelated files in a bucket.

Keep the local objects for offline backups. The bucket alone cannot
restore a profile. The access registry and ordered changes, including new
media edits, still rely on the relay databases. Keep old blobs available
for devices resuming interrupted downloads.

### Join from another device

On iPhone or iPad, use a native build from this branch. From the library's **+** menu
choose **Orbit Sync → Choose invitation**. Select `join.orbit` in Files. After confirmation,
quit and reopen Orbit. The paired collection has its own folder. Choose **Orbit Sync →
Original collection** and reopen to return to your local data. Only one paired collection
is supported. The app stores the connection credentials in Keychain. Remove the invitation
from Files when finished. The widget continues to reflect the original collection.

If Orbit reports a missing database, link or media folder, keep the device's
remaining files together. Restore the original profile with its matching key,
database, SQLite sidecar files, `collection.media` and `orbit-media` from a
consistent copy. Never create an empty folder to silence a warning. An empty
folder can look like a request to delete every attachment. Reopen the same
profile after repair. Starting from a new invitation cannot recover grades
that only exist in this device's queue. On iOS the account reference still
needs its matching Keychain entry on this device.

For another Mac or browser workspace, install the verified seed into a new directory.

```sh
node apps/sync/join.ts /private/path/join.orbit ".orbit-data/second/User 1"
ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/second/User 1" node apps/api/src/start.ts
```

If the transfer stops, retry with the same invitation and destination. Clients recheck
cached ciphertext and fetch missing or corrupt objects. They verify the files and open
the native database in staging before installing it. The first connection then replays
all later changes. Pairing leaves existing profiles in place and does not merge them.

### Start a new replica from a confirmed snapshot

This optional shortcut is for a **new Mac, web workspace or iOS installation**
on the current build. Use the ordinary invitation for older clients. Leave existing
replicas in place, especially when they have unsent changes.

On the trusted enrollment desktop, choose a new output directory. The builder
uses the original desktop credential. By default it downloads the original database.
It replays the collection log in private temporary storage. Allow space for
two plaintext copies there and the encrypted output. The relay can remain live.

```sh
node apps/sync/snapshot.ts .orbit-data/pair .orbit-data/confirmed-objects
```

For a signed enrollment, you can start from the last published snapshot
using its [retention receipt](#archive-older-collection-packets-during-restore).
Keep both receipts on the trusted desktop. Use fresh output paths each time.

```sh
node apps/sync/snapshot.ts .orbit-data/pair .orbit-data/confirmed-objects \
  .orbit-data/new-receipt.txt --from-receipt .orbit-data/retention.txt
```

The builder verifies the owner signature, checks the earlier snapshot against
the live relay and replays only changes after its cursor. It still needs the
original encrypted manifest for the attachment inventory. The new snapshot
contains a full collection and works with a normal snapshot invitation.
No receipt needs to travel to the joining device.

Copy all files inside `.orbit-data/confirmed-objects` into the relay's
`objects/` alongside its existing files. Keep every old object. Existing
invitations, retries and the new manifest still depend on the original media.
Use the manifest digest printed by your own builder to issue a fresh invitation.

```sh
node apps/sync/devices.ts .orbit-data/pair invite /private/path/join.orbit SNAPSHOT_DIGEST
```

Deliver the invitation privately. On iOS select the file in the pairing screen.
On Mac or web use the usual `join.ts` command. Each client checks the staged
database and asks the active relay to verify its
cursor and history digest before installation. A shorter or divergent history
stops the join. Repair the relay before retrying the same invitation.

```text
collection   seed -> confirmed prefix at N | replay N+1 onward
media        original seed                 | replay from zero
```

The snapshot includes accepted grades even when their replies were lost.
Pending work stays on its originating device. This command never expires
cursors or prunes the relay. Keep independent backups.

### First open and offline media

New enrollments with more than eight media files or over 2 MiB of media start
with the study database. These thresholds are Orbit defaults. The receiving
device verifies the database and persists the list of remaining encrypted
objects before switching profiles. Empty files and dotfiles still install during
pairing. Older invitations without the background hint keep the original behavior.

Study can start as soon as the database opens. The library shows the remaining
file count. Keep the app open and connected until it clears before relying on
the attachments offline. On Mac and web, append `--all-media` to the join
command to require every original file before opening the copy. Both modes
still need to catch up on changes made since enrollment.

- Initial objects use the device credential and a separate seed key. Keep
  `orbit-sync.json` private on Mac. iOS keeps the key in Keychain. Neither
  the JS view nor the relay gets the key.
- The receiver first checks for newer files and deletions. Once the media log
  is caught up, a file on the active review can interrupt another file at
  the next chunk boundary. Every authenticated chunk is checkpointed on disk.
  The complete file appears only after size and digest verification. Budget for
  both private recovery objects and working files on disk. A device can need
  about twice the original media size before subsequent edits or conflicts.
- The scanner tracks which files have actually arrived. A missing initial file
  cannot become a deletion. New local files and ordered replacements supersede
  outstanding downloads for the working folder. A failed chunk moves behind other work and retries
  with backoff. If a seed object is missing, restore it from a relay backup.
- When a peer replaces or deletes a file before its initial download
  finishes, Orbit keeps the checkpoint and finishes the original privately. A disconnected
  device may still have a note referencing that file. The download counts
  toward the remaining files and yields to current attachments. Once verified,
  the old version appears in **Saved versions** for that field. Recovery
  creates a separate copy so a newer file with the same name stays intact.
  Finish these downloads before rotating to a new relay generation.
- New pairings also keep the encrypted chunk IDs for nonempty attachments
  already present at pairing, including on the publishing Mac. If another
  app overwrites or deletes the original before Orbit archives it, Orbit
  can download the original privately after the change syncs. An intact
  local copy takes priority. For ordered edits, the previous version appears in
  **Saved versions** once its bytes have been verified. A competing edit
  has one entry for both versions. If the original is still downloading,
  wait for attachment sync to finish before recovering it.
  Keep the initial relay objects available. Older inventories that recorded
  only the file digest cannot reconstruct a lost original this way.
- If a referenced local image or recording is missing, the reviewer offers
  **Bury until tomorrow**. This changes the queue on synced devices without
  recording a grade. Manual reveal and grading remain available. Mac and web
  pause auto advance while checking or waiting for the file. An installation
  triggers another local check. A playback error can also switch auto advance off.
- The check looks for nonempty regular files referenced by HTML media tags or
  Anki sound tags. It does not test decoding, infer whether a file is essential,
  or discover media generated by scripts, CSS or external sites.

## Manage device access

Run these commands on a trusted computer with the original `owner.json`. You can move
that file to its own private directory and pass the new directory as the first argument.

```sh
node apps/sync/devices.ts .orbit-data/pair list
node apps/sync/devices.ts .orbit-data/pair invite .orbit-data/pair/second.orbit
node apps/sync/devices.ts .orbit-data/pair revoke DEVICE_ID
node apps/sync/devices.ts .orbit-data/pair revoke-others KEEP_DEVICE_ID
node apps/sync/devices.ts .orbit-data/pair resume DEVICE_ID
```

Use the 16-character IDs from `list`. The client label is self-reported. Match a device
using its invitation ID and pairing time. The list omits raw credentials. Each new
invitation is good for one installation within 24 hours of issue. If registration
times out, check that its ID is waiting before sharing the file. Use a new filename
for each invitation. The three-card sample supports management but has no seed to share.

- **Lost device or invite.** Revoke the device ID or its invitation ID. The server
  checks access again after idle polls and before each log transaction or seed read.
  Revoking an invitation after it was claimed also blocks the corresponding device.
  `revoke-others` preserves one active device, defaulting to the original Mac,
  and cancels all other sessions and waiting invites. Revocation is permanent.
- **Returning after 30 days offline.** A device session expires after 30 days without
  server activity. Confirm its identity, run `resume` for its expired ID, then choose
  **Retry sync** in the library. A rejected credential pauses automatic network
  requests. The local collection and pending work remain available. Restarting the
  app also checks access again. `resume` cannot reactivate a revoked device.
- **After a server restore.** A device marked `paused` needs owner confirmation.
  Check for later revocations before using `resume`. See [restore instructions](#restore-a-verified-backup).
- **Limits.** Revocation cannot retract downloads, stop data already in transit,
  rotate encryption keys or erase a lost device. Secure the owner file independently.
  Anyone with that file can issue new invitations. If it was on a lost device, treat
  the whole enrollment as compromised. Preserve private copies of all unsent changes.

### Pin the signed enrollment

Each new enrollment creates an Ed25519 signing key on the owner machine.
Run this command there and copy the **public** 64-character result into
the host configuration as `ORBIT_MEMBERSHIP_KEY`. Keep that configuration
separate from the relay backup. Never copy `owner.json` to the relay.

```sh
node apps/sync/devices.ts .orbit-data/pair generation
```

The key identifies one enrollment. Set it before starting the relay. For
a container, pass the host variable with `-e ORBIT_MEMBERSHIP_KEY`.
After [rotating keys](#rotate-keys-after-revocation), pin the new enrollment
on the replacement host and keep the previous endpoint offline. A pinned
server refuses to start with a different enrollment or an unsigned registry.
Without the pin the relay trusts the public key in its own database, so a
complete restore of an older enrollment can also restore its trust settings.

```text
owner signs initial device grants and one-use invitations
    |
    +-- signed invitation --> claim binds a single device verifier
                                  |
                                  +-- protected request checks both signatures
```

The owner's signing seed stays in the private owner file. The invitation's
random bearer secret also serves as its one-use signing seed. The relay uses
it during claim to sign the new device verifier and stores the resulting
certificate with the claim. The [membership checks](test/membership.test.ts)
cover protected collection, attachment, seed, pairing and operator routes.
Expiration, revocation and optional account approval still apply.

These signatures cover grant membership. A stolen bearer credential can still
be used until revoked. They do not sign individual edits or authenticate the
relay to other devices. A backup from the same enrollment can predate a
revocation. [Carry forward surviving revocations](#keep-later-device-revocations)
and review the device list before resuming transfers.

Legacy unsigned registries work without a pin. Upgrade the operator tools
and relay together. To move an existing unsigned registry to signed grants,
rotate into a fresh enrollment and pin the new public key.

### Recover a missing desktop link

Use this when an enrolled desktop still has its collection, media folder and
`orbit-media` journal but lost `orbit-sync.json`. Quit Orbit and make a private
backup of the entire profile first. Keep it closed during recovery. If you
suspect the owner credential was exposed, treat the enrollment as compromised.
This procedure replaces the device session and **keeps the collection key**.

1. On the trusted owner machine, identify and revoke the old session. Issue a
   fresh single-use invitation for the same enrollment.

   ```sh
   node apps/sync/devices.ts .orbit-data/pair list
   node apps/sync/devices.ts .orbit-data/pair revoke OLD_DEVICE_ID
   node apps/sync/devices.ts .orbit-data/pair invite .orbit-data/pair/recovery.orbit
   ```

2. Transfer that invitation privately to the desktop. Use the existing profile
   directory containing `collection.anki2`. Only accept an invitation from your
   trusted owner because it determines which server receives future uploads.

   ```sh
   node apps/sync/recover-link.ts recovery.orbit "/path/to/User 1"
   ```

   The command claims a separate device credential and downloads the encrypted
   manifest. It checks the recovered key against the existing profile before
   creating the missing link. It never replaces a link, database or journal.
   The profile filesystem must support hard links for atomic publication.

3. If interrupted, retry with the same invitation and profile path. Keep the
   hidden recovery directory with the profile until the retry succeeds.
   A collection mismatch can consume the invitation before the check fails.
   Revoke that invitation by its ID before requesting the correct one.
4. Open Orbit and confirm the queues drain. Check the new session with `list`
   and keep its ID for future access changes. If this replaced the original
   Mac, supply the new ID explicitly when using `revoke-others`.

This requires an accessible relay with the original encrypted seed and a
trusted owner who can issue invitations. It cannot reconstruct missing local
edits or rotate the shared key.

### Recover a missing iOS Keychain entry

A device restore can bring back the paired collection while leaving its
device-only key behind. Keep Orbit installed. Deleting the app could erase
unsent changes. Unlock the device before checking for a missing key.

1. On the trusted owner machine, revoke the old session and issue a new
   single-use invitation for the same enrollment using the commands above.
   Approve the invitation through the account service if enabled.
2. On the phone or iPad, choose **+ → Orbit Sync → Choose invitation** and
   select the private file. The menu remains available when the collection
   fails to open. If interrupted, retry with the same file.
3. Close and reopen Orbit. Check that saved changes reach a second device
   and the owner sees the replacement session. Revoke any unused invitations.

The phone checks the authenticated manifest against the original database
and attachment journal before adding the missing Keychain item. Existing
items cannot be overwritten. A locked Keychain, missing account reference
or lost local database requires separate attention. You can still choose
**Original collection** and reopen Orbit to use the separate local library.
This procedure restores access under the existing collection key. It cannot
remove knowledge of that key from a previously authorized device.

### Rotate keys after revocation

For a trusted enrollment with a lost device, the owner can prepare a new
private enrollment from the original desktop. This is a manual cutover to a
different endpoint. It creates fresh collection and seed keys, owner and device
credentials, and a new invitation. The old relay remains paused. A revoked
device retains anything it already downloaded or could decrypt with its old key.

**Before starting**, account for every remaining device. A paused relay cannot
tell whether an offline phone still holds unsent grades. Keep separate private
backups of the profiles, owner file and relay. Do not proceed with unsent work
on another device or an untrusted desktop. The tool requires the original
enrollment layout with `owner.json` and `mac/User 1` together on a trusted host.

1. Revoke the lost device and any outstanding invitations. Finish syncing the
   remaining devices, resolve conflicts and wait for attachments to finish.
   Close all apps after the original desktop has received the final changes.
2. Inspect the old service and pause it using the revision from the status
   report. Choose a new directory outside the enrollment and a separate URL.

   ```sh
   node apps/sync/service.ts /private/current status
   node apps/sync/service.ts /private/current pause REVISION
   node apps/sync/rotate.ts /private/current /private/next https://new.example.org/v1/changes
   ```

3. Compare the reported note, card, review and attachment counts. Deploy only
   `/private/next/relay` to the new host. Keep the owner file, desktop profile
   and invitation private. [Pin the replacement enrollment](#pin-the-signed-enrollment)
   before startup. Configure account approvals separately if enabled.
4. Open the new desktop profile and pair a fresh installation with the new
   invitation. Verify the library, schedules and media before studying. Issue a
   distinct invitation per additional device. On an already paired iPhone
   or iPad, [switch to the new keys](#switch-an-existing-ios-installation-to-new-keys)
   using the invitation for that device.
5. Keep the old endpoint offline. Preserve the original profiles for their
   receipt and conflict history. Once you study in the new enrollment, the
   two histories are independent. Switching back cannot merge later work.

The [rotation checks](test/rotation.test.ts) compare both journal positions
and fingerprints with the paused relay. The publisher checks attachment bytes
against the confirmed inventory, then checks the pause revision and local
database versions again. A failed check leaves the old profile intact. If the
desktop was behind, resume the old service with its current revision, finish
syncing trusted devices and repeat from step 2.

### Switch an existing iOS installation to new keys

Keep both installations intact until you have verified the new library. The
old key and both journals are needed to check continuity. If the Keychain
entry is missing, recover it **before** pausing the previous enrollment.

1. Choose **+ → Orbit Sync → Original collection** and reopen Orbit. This
   closes the paired database so a grade cannot be saved to it mid-switch.
2. Choose **+ → Orbit Sync → Switch to new keys**. Select the new private
   invitation from the trusted owner. Allow storage for both collections.
3. Reopen Orbit. Verify your latest review, deck edits and attachments.
   A previously paused profile stays paused. Resume it explicitly when ready.

Orbit checks for queued grades, unsent attachments and unresolved conflicts
before claiming the invitation. The encrypted manifest carries a tag computed
from the previous key, both log positions and fingerprints, and the new key.
A mismatch stops the switch. This check cannot identify the sender. Anyone
with the previous key could create a tag, so verify the invitation source.

Orbit checks the queues again after downloading and swaps the two folders in
one filesystem operation. The old folder and Keychain entry remain on the
device. There is no in-app archive browser or automatic merge between the
two enrollments. If interrupted before the swap, retry the same invitation.
If either journal is behind or the phone has unsent work, preserve the phone,
reconcile with the owner and prepare a fresh rotation after syncing. Never
discard local data to bypass a failed check.

## Pause one profile

On a paired profile, choose **Pause sync** in desktop **Settings → Account**,
the web workspace sidebar, or the iOS **Add or import** menu. Choose **Resume sync**
in the same place to reconnect. On iOS the library also offers Resume while paused.

Pausing persists across restarts. All tabs using the same web workspace share
the setting. Other devices keep syncing. Grades and edits continue to save
locally, including changes made after restart. An exchange already sent
to the server can still finish. Resuming sends queued work and downloads
changes in server order. A recovery issue or missing device approval may
still need attention.

## Pause the relay for maintenance

Use the operator machine with the private `owner.json` in the pair directory.
This controls all devices on **one relay**. It requires a per-device setup and
a server with the [service controls](src/access/service.rs). Older shared-token
installations have no owner. Stop that process for maintenance.

```sh
node apps/sync/service.ts .orbit-data/pair status
node apps/sync/service.ts .orbit-data/pair pause 0
node apps/sync/service.ts .orbit-data/pair status
node apps/sync/service.ts .orbit-data/pair resume 1
```

Replace 0 and 1 with the `revision` from the immediately preceding report.
Each change increments the revision. An old command gets HTTP 409. If a
request times out, check status again before acting. The relay may already
have saved the change. A pause survives restart and a backup taken while paused.
After restoring, confirm each device as usual. Resuming the service leaves
individual revocations and device restrictions intact.

A pause waits for current database operations to finish, wakes idle readers,
and rejects further uploads, downloads and pairing with HTTP 503. Replies
already in transit may still arrive. Owner commands and `/healthz` remain
available. Devices can continue to study and edit. They may display an offline
notice and retry automatically after maintenance. Keep every local queue.

The owner report includes the pause state, revision, and separate collection
and media cursors and database sizes. SQLite sizes include allocated pages and
indexes. Reserve extra disk space for write-ahead logs, temporary files, grants
and initial snapshots. These numbers describe the server. An offline phone
can have changes the server has never seen.

## Inspect a local queue without syncing

The [diagnostic command](diagnose.ts) opens a paired profile's databases
read-only. It needs neither a key nor a network connection. Use a profile
directory containing `collection.anki2`. To compare positions, save a fresh
owner report for **that same collection** and pass it as the second argument.

```sh
node apps/sync/diagnose.ts ".orbit-data/pair/mac/User 1"
node apps/sync/service.ts .orbit-data/pair status > .orbit-data/status.json
node apps/sync/diagnose.ts ".orbit-data/pair/mac/User 1" .orbit-data/status.json
```

- `pending` counts local changes waiting for their ordered echoes. Under
  `savedFiles` it counts attachment jobs. Under `media` it counts sealed
  chunks. A handoff can briefly appear in both queues. Keep these counts separate.
- `oldestAgeSeconds` measures time since the oldest pending save. A null age
  means an empty queue, an older entry with no timestamp or a clock discrepancy.
  Retrying and restarting preserve known times.
- `cursorLag` subtracts this device's applied position from the supplied
  server position for that stream. A negative number can mean an older report
  or a restored server. Check the collection and take another sample. Matching
  positions alone cannot verify history. A missing report leaves the gap unknown.
- A null media sample means there is no local attachment journal or record
  of a previous open. If the initialization marker survives but the database
  is missing, diagnostics fail instead of reporting an unused queue. The
  [shared TypeScript report](../../packages/sync-client/src/diagnostics.ts)
  omits names, content, credentials, identifiers and paths. Only share the
  report itself. It still reveals activity counts.

## Start a sample pair instead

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
Rust toolchain, a C compiler for bundled SQLite, and a private directory containing `access.sqlite`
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
directories, ports and credentials for independent collections. Legacy directories containing
only a `token` file for authentication retain shared data access and v1 pairing.
They have no individual session controls. Never replace a live access registry
with a fresh enrollment or a legacy token.

### Container option

From `apps/sync`, use the repository root as the build context so Cargo can read the shared engine. The example overrides the image user to the
unprivileged user who owns the relay directory. Mount the whole directory to persist SQLite
and its write-ahead log. Publish only to loopback on the host.

```sh
docker build -f Dockerfile -t orbit-sync ../..
docker run -d --name orbit-sync --restart unless-stopped \
  --user "$(id -u):$(id -g)" -p 127.0.0.1:4181:4181 \
  -v /absolute/path/to/pair/relay:/data \
  -v /absolute/path/to/private/backups:/backups orbit-sync
```

Create the private backup parent first and give the container user write access.
Use a new name for each backup. Run the backup in the server container so SQLite
sees the same local files and locks.

```sh
docker exec orbit-sync orbit-sync --backup /data /backups/before-upgrade
docker exec orbit-sync orbit-sync --verify /backups/before-upgrade
```

### Limit database growth

The server adds no limits by default. To give recordings and pictures a
separate budget, set either or both environment variables before starting
the service. This example allows 1 GiB for the collection and 8 GiB for
attachments. With Docker, pass each setting with `-e` before the image name.

```sh
ORBIT_COLLECTION_MAX_BYTES=1073741824 ORBIT_MEDIA_MAX_BYTES=8589934592 \
  orbit-sync /absolute/path/to/pair/relay
```

Use positive whole byte counts. A zero or malformed value stops startup.
The server reports each effective limit after it initializes the schema.
[SQLite allocates whole pages](https://sqlite.org/pragma.html#pragma_max_page_count).
Orbit rounds down to a page boundary, with a minimum of one page. If the file
is already larger, SQLite keeps the allocated pages and blocks further growth.
Room inside those pages can still hold new changes.

These limits cover `stream.sqlite` and `media.sqlite`, including indexes.
Leave additional disk space for the access registry, pairing objects,
write-ahead logs, temporary files, migrations and backups. Neither limit
reserves space. An exhausted volume can still affect both streams.

When SQLite reports a full database, the relay returns
[HTTP 507](https://www.rfc-editor.org/rfc/rfc4918#section-11.5).
Current clients pause that stream and retain the original changes. Older
clients may report an ordinary connection failure and keep retrying.
Check free disk space and the effective limits in the startup log. Expand
the volume or raise the relevant limit and restart with the **same data
directory**. Never delete the database, its sidecar files or the device's
profile to make room. Choose **Retry sync** on the affected devices.
The [recovery tests](test/capacity.test.ts) cover both streams.

### Back up a running server

Run the current relay once to initialize its databases. From the host, run
the following as the service user, choosing a new path outside the data directory.

```sh
orbit-sync --backup /srv/orbit/relay /srv/backups/before-upgrade
orbit-sync --verify /srv/backups/before-upgrade
```

The command captures both logs, their server decisions, the access registry and
the encrypted objects used for initial pairing. It reports the last position of
each log and the number of seed objects. Keep that output with the backup.
The [SQLite readers](src/backup/databases.rs) briefly reserve all three writers,
then release them before copying pages. New writes continue and belong to the
next backup. Allow extra disk space for the copy and SQLite's write-ahead logs
during a large backup. Both logs retain their full history. You can
[pack them during restore](#pack-encrypted-logs-during-restore).

For a published seed, backup checks local files first. Give the backup
process the relay's `ORBIT_BLOB_URL` and read credentials to recover
missing files directly into the archive. If any published file cannot
be recovered or fails verification, the command leaves the archive
unsealed. Verification and restore work offline.

Keep the whole backup private. Verify it again after moving it off the host.
The checksum detects missing or damaged archived files. It cannot prove the
original relay was complete, identify missing unpublished objects, or
authenticate a backup from an untrusted source. Keep the original seed,
`owner.json`, keys and paired profiles separately. A relay has no copy of an
unsent grade. The three-card sample normally has zero seed objects.

A legacy shared-token relay cannot pause individual devices. Stop it before
manually copying its **entire** directory including `token`, both SQLite
databases, their sidecar files and `objects/`. The new commands require
per-device access. A manual copy of a live SQLite directory can miss commits.

### Reproduce the recovery checks

From a built checkout, run these tests with Bash or Zsh. They start temporary
loopback servers and create disposable profiles. No personal backup is needed.

```sh
cd apps/sync
cargo build --locked --release
ORBIT_SYNC_BINARY="$PWD/target/release/orbit-sync" \
  node --test test/{recover-cursor,restore-access,retention,rotation,backup,recover-link,membership,attachment-retirement}.test.ts
```

For independent review, trace one lost phone through [the second restore](test/recover-cursor.test.ts).
The backup predates revocation. The stopped relay supplies the newer access
registry while the owner authorizes packet expiration. The phone must retain
its offline grade locally, fail to upload it and receive HTTP 401 for the same
snapshot an approved desktop can download. Check the operator's procedure for
[keeping later revocations](#keep-later-device-revocations) separately. An old
backup alone cannot tell the operator which phones were lost.

Also review what survives [expiration](#expire-older-collection-packets-during-restore)
in snapshots, attachment journals, backups and offline copies. The tests
exercise recovery and access decisions. Independent review still needs to
verify key custody, deletion and retention on the deployment under review.

### Restore a verified backup

1. Stop the original relay before switching over. Preserve it and all device
   profiles. Pick the latest **matching** backup. A valid checksum alone
   cannot tell you whether a later grade or device revocation is missing.
2. Restore into a new directory on the host. With Docker, run the same command
   in a one-off container with the backup and new parent mounted. The destination
   must be outside the backup and must not exist. A failed command can leave a
   partial directory. Keep it separate and use a fresh name on retry.
   When the original access registry survives, [carry forward later revocations](#keep-later-device-revocations)
   during this step.

   ```sh
   orbit-sync --restore /srv/backups/before-upgrade /srv/orbit/recovered
   ```

   For the container image, use the same private backup parent as above
   and mount the directory that will hold the new relay separately.

   ```sh
   docker run --rm --network none --user "$(id -u):$(id -g)" \
     -v /absolute/path/to/private/backups:/backups:ro \
     -v /absolute/path/to/new-parent:/restore orbit-sync \
     --restore /backups/before-upgrade /restore/recovered
   ```

3. Start the restored directory privately. Keep public traffic away until the
   owner can use the management endpoint through a trusted route. The backup
   itself is never a runnable server. Restore pauses every device, disables
   existing invitations and preserves recorded revocations. A device revoked
   **after** this backup can still appear paused if the supplied records
   predate its revocation. Revoke it again. Confirm
   each remaining device by its original ID before resuming it. A device
   enrolled after the backup needs separate recovery. Preserve its local work.
4. Use the [owner commands](#manage-device-access) from the operator machine,
   then return the verified server to its original endpoint. Choose **Retry sync**
   on each confirmed device. Confirm queues drain and review competing answers.
   If a device remembers later history, [recover the matching log](#recover-from-a-history-mismatch).
   Never advance a cursor manually to bypass the check.

The [restore tests](test/backup.test.ts) cover a lost upload reply, competing
offline grades, revoked access, damaged files and an older backup missing a grade.

### Keep later device revocations

Suppose Monday’s backup is the last usable collection and you revoked a lost
phone on Tuesday. If the original relay’s access database survived, use it
during step 2 to keep the phone revoked. The same option works with
`--restore-packed`.

```sh
orbit-sync --restore /srv/backups/monday /srv/orbit/recovered \
  --revocations-from /srv/orbit/stopped-relay
```

Stop the original relay first and keep its directory intact, including
`access.sqlite` and any SQLite sidecars. Point the option at that directory.
Use a new destination outside both sources. The restore reads the access
registry even if the original collection or media log is unusable.

- A device revoked in either registry stays revoked. Every other archived
  device starts paused. All archived invitations are disabled.
- Devices and invitations issued after the backup receive no access. Recover
  those devices separately, preserving their local work.
- A missing registry, different owner or missing archived device stops the
  restore before the new relay can serve requests.

The [restore checks](test/restore-access.test.ts) cannot establish that the
supplied directory is the newest copy. Reconcile the list with the owner’s
records before resuming devices. This option concerns relay device grants.
Back up and recover the optional account service separately.

### Pack encrypted logs during restore

To save disk space, substitute this command in step 2 of the restore procedure.
Keep the original backup and follow the same device checks before resuming sync.

```sh
orbit-sync --restore-packed /srv/backups/before-upgrade /srv/orbit/recovered
```

The relay checks the backup seal, then verifies the sequence of receipts for
both logs in the private copy. It stores encrypted packets as binary and checks
that each one reproduces the exact text originally sent. If either log fails,
the restore stops before enabling access. Allow temporary space for the restored
copy, a second packet table and SQLite's database rebuild.

Binary packets use half the space of hexadecimal text. Actual savings depend on
the share of the database occupied by packets. The relay prints both sizes.
All history stays available, including deleted content and old upload IDs.
A phone can return after months offline and resume at its previous position
as long as the backup includes the history it already saw.

**Keep using a relay version that supports packed restores.** Older binaries
cannot append to packed logs. A normal backup and restore of a packed relay
preserves that format. Devices use the same wire protocol throughout.

### Offload attachment history

Hosts with large recordings can move existing encrypted media packets to
[private object storage](#optional-cloud-storage-for-encrypted-objects).
Configure a dedicated bucket prefix and read/write credentials for the
restore process. Follow the normal restore procedure using this command
in step 2. Keep the original backup until you have tested the new copy.

```sh
orbit-sync --restore-packed /srv/backups/before-upgrade /srv/orbit/recovered --offload-media
```

The command publishes the seed, then uploads and reads back each encrypted
media packet of at least 32 KiB. The threshold applies to individual
packets. Smaller packets stay inline to avoid a network request for every
small change. SQLite retains the order, byte counts and digests for retry
checks. A failed conversion leaves access disabled. Uploaded objects may
remain in the bucket. Never delete a prefix still used by a live relay.

Run the restored relay and future backups with the same `ORBIT_BLOB_URL`
and read access. A bucket outage interrupts historical downloads. A device
already caught up can keep uploading new files. When a review requests
a preview ahead of the current page, the relay gives that optional read
150 ms in parallel with the ordered download. A slow preview drops out
of the reply. Its packets still arrive through normal replay.

New packets commit to
SQLite immediately and stay there until another packed restore with
`--offload-media`. This is an explicit maintenance operation.

Allow space for the full history during backup. The backup process reads
offloaded packets back into the private SQLite copy and checks their
digests before sealing it. To return to local storage, restore this
backup without `--offload-media` and start the new copy without
`ORBIT_BLOB_URL`. Never start an older relay binary on offloaded data.

### Archive older collection packets during restore

This optional procedure reduces the active SQLite file for a signed
enrollment. It keeps the encrypted history on disk. Budget space for
both the restored databases and the recovery files. For a small library
the index can cost more space than it saves. The database quota covers
SQLite pages only. Monitor the size of `objects/` separately.

1. On the original trusted desktop, build a [confirmed snapshot](#start-a-new-replica-from-a-confirmed-snapshot)
   and request a signed receipt. Choose a fresh directory and a separate
   receipt file. Keep `owner.json` on the trusted desktop.

   ```sh
   node apps/sync/snapshot.ts .orbit-data/pair .orbit-data/confirmed-objects .orbit-data/retention.txt
   ```

2. Copy the contents of `confirmed-objects/` into the host's existing
   `objects/`. Keep every existing file. Transfer `retention.txt` separately,
   outside that directory. The receipt lists opaque object IDs, the collection
   position, its history digest and an owner signature. It contains no keys.
3. Follow the backup and restore procedure above. Make the backup **after**
   copying the snapshot objects. Prevent writes between the final backup and
   cutover. Use the signed receipt when restoring into a fresh directory.

   ```sh
   orbit-sync --restore-packed /srv/backups/before-upgrade /srv/orbit/recovered \
     --retain-from /srv/retention.txt
   ```

   When carrying forward newer revocations, append `--revocations-from STOPPED_RELAY_DIRECTORY`.
   Keep the original relay offline and follow the normal device approval checks.
   Use the current server for all future starts and restores of this copy.

The host verifies the enrollment signature, the snapshot inventory and
the exact history at the signed position. It moves packet bodies through
that position into immutable recovery files. It keeps operation IDs,
checkpoints, decisions and resource versions in SQLite. Later receipts can
advance this boundary. Ordinary backups include the recovery files and
refuse to seal a copy if any required file is missing.

An older device still sends its saved cursor. The relay reads missing
packets from recovery files and then from SQLite. Lost replies use the
same byte comparison as live uploads. **Never delete the recovery files.**
This procedure preserves old cursors and deleted content. The server has
no automatic expiration policy.

### Expire older collection packets during restore

Only use this if you can recover **every** enrolled device. Existing desktop
and iOS installations behind the cutoff will need new snapshot invitations.
Older builds may need updating. A client at the cutoff or later continues
normally. Keep using a relay build that understands expiration. Keep a
separate, verified backup with all packets for rollback.

1. [Build a confirmed snapshot and receipt](#archive-older-collection-packets-during-restore),
   publish its encrypted objects and test a fresh join. Choose the most
   recent archived snapshot or one beyond it. Keep the receipt on the trusted
   desktop for future incremental snapshots.
2. On that desktop, authorize this specific cutoff. The authorization is
   reusable for backups of this enrollment with the same prefix. Transfer
   only the resulting proof privately to the operator.

   ```sh
   node apps/sync/authorize-expiration.ts .orbit-data/pair .orbit-data/retention.txt .orbit-data/expire.txt
   ```

3. Stop writes and make a verified backup that includes the published
   snapshot. Restore into a **new** directory. Follow the usual revocation
   and device approval procedure before making it available.

   ```sh
   orbit-sync --restore-packed /srv/backups/full /srv/orbit/new --expire-through /private/expire.txt
   ```

The new copy removes the old collection packet blocks. It preserves IDs,
server decisions, checkpoints and a SHA-256 digest per packet for retries.
This is storage compaction. Seed objects, snapshots, attachments and previous
backups can still contain deleted material. Allow temporary space for the
full archive during restore. Never remove files from a running relay.

A request below the cutoff receives HTTP 412 before any upload is accepted.
The same warning also covers a divergent history. Confirm the reason with
the owner before [recovering a desktop](#recover-an-offline-desktop-from-a-confirmed-snapshot)
or [recovering an iPhone](#recover-an-offline-iphone-from-a-confirmed-snapshot).
Use the latest confirmed manifest for new invitations. Build future snapshots
with `--from-receipt` since replay from the original seed is no longer possible.

### Recover an offline desktop from a confirmed snapshot

Use this when a desktop can no longer read old collection packets. Ordinary
offline devices should reconnect normally. Keep the original profile closed
throughout recovery and make an independent backup first. Use a verified
[confirmed snapshot](#start-a-new-replica-from-a-confirmed-snapshot) from the
same enrollment and relay URL, at least as recent as the desktop's last
confirmed change. All packets after the snapshot must still be readable.

On the trusted desktop, issue a fresh device invitation for that snapshot.
Transfer it privately to the affected desktop. Choose a new profile path
outside the original profile, under an existing directory.

```sh
node apps/sync/devices.ts .orbit-data/pair invite /private/path/recovery.orbit SNAPSHOT_DIGEST
node apps/sync/join.ts /private/path/recovery.orbit NEW_PROFILE --recover-from CLOSED_PROFILE
```

**This sends pending collection changes immediately, even when background
sync was paused.** The command compares local receipts with the snapshot,
skips decisions already recorded and submits outstanding operations under
their original IDs. The relay can still record a conflict. A failed attempt
may already have committed some changes. Leave the pairing cache in place
and retry with the same invitation, source and destination.

The replacement keeps the pause setting, working media files and independent
attachment queue. Both media directories must contain regular files only.
Other local preferences stay in the original profile. Open only the new
profile, resume sync when ready and verify reviews, decks, conflicts and
attachments before retiring the original device grant. Keep the backup.

### Recover an offline iPhone from a confirmed snapshot

Back up the phone and issue a fresh invitation as above. Use the same
enrollment and URL, with a snapshot at or beyond the device's saved position.
Allow space for the previous profile, the new one and a temporary database copy.

1. Choose **+ → Orbit Sync → Original collection**, then close and reopen
   Orbit. This keeps the paired database closed throughout the transfer.
2. Choose **+ → Orbit Sync → Recover from snapshot** and select the owner's
   invitation. **Pending collection changes are sent even when paused.**
   Keep the app open. If the operation stops, retry with the same invitation.
3. Reopen Orbit and check reviews, conflicts and attachments. The previous
   paired folder stays archived on the device. The new one keeps the pause
   setting and resumes the same media queue when transfers are enabled.
   Retire the previous device grant after verifying recovery.

A missing Keychain item requires restoring sync access first. This procedure
cannot repair a divergent history or a missing attachment journal.

### Recover a missing attachment journal

Keep `collection.media` and `orbit-media` together when backing up a closed
profile. The first directory contains the files you can see today. The second
can also hold earlier versions waiting for the server to confirm them. A
fresh scan of today's files cannot recreate those pending changes.

After successfully opening the journal, Orbit leaves an empty
`orbit-media/journal.initialized` file beside `state.sqlite`. If only that
database disappears, attachment sync stops before creating a replacement.
The [native opener](../../packages/anki-core/native/src/media/journal.rs)
also checks the original journal tables and the last received position.
Restore the complete matching folder from the same device with the app
closed. Keep a separate copy of any newer local files. Never delete the
marker to clear an error.

If both the marker and database disappear, the folder can look like a new
pairing. The same limitation applies to a backup made before the first
marker was written. Keep the original profile until you verify pending
uploads and the restored files on another device. See the
[recovery tests](test/media-journal.test.ts).

### Interrupted attachment downloads

Orbit can [rebuild a damaged partial download](test/media-repair.test.ts)
from the original relay. If the local file is short, Orbit resumes at the
first incomplete chunk. If the length looks right but the final checksum
fails, Orbit discards the temporary file and fetches the chunks again on
retry. The existing attachment stays usable until the replacement verifies.
Leave the attachment journal in place. Its receipts identify the chunks
to request, even after restarting Orbit.

### Recover from a history mismatch

Orbit checks collection and attachment history independently. If a server
is missing a previously saved change or the order of IDs differs through a
checked position, Orbit pauses that stream. A server can have
the same number of rows and the same last ID after a restore and still fail
this check. Study and editing continue locally. A warning about attachment
history alone leaves grade and deck sync running. Preserve the entire
`orbit-media` folder alongside `collection.media` on each device. It includes
partial downloads, saved edits and receipts for files shown early.

1. Stop the relay. Keep every device profile and a separate copy of each server
   directory, including any changes made since the restore. Avoid re-pairing,
   clearing a queue or changing a cursor by hand.
2. Check that the endpoint routes to one server and the intended collection.
   Locate the latest intact copy containing the shared history. Restore the
   whole directory together and recheck device grants. For a backup created
   by `orbit-sync --backup`, follow the [restore procedure](#restore-a-verified-backup).
3. Start the matching server and use **Retry sync**. Confirm that pending
   counts drain and review any competing edits. The server checks history
   again before accepting the queued changes.

If multiple copies have diverged, preserve them for manual recovery. Orbit
cannot automatically reconstruct lost rows or combine two unrelated histories.
The [restore tests](test/checkpoint.test.ts) show how the check protects grades.
The [attachment tests](test/media-checkpoint.test.ts) cover files shown early,
partial downloads and restoring the wrong log. These checks compare the
ordered packet IDs. They cannot establish that the server is trustworthy or
recover damaged bytes. Clients still authenticate the encrypted payloads.

### Recover an unreadable encrypted change

If Orbit says it couldn't verify encrypted change 42, that device has saved
through 41. It may have downloaded later changes, but it cannot apply them
yet. Collection sync pauses for this session. Local study and editing still
work. A restart can send queued changes again, so keep the server's latest
copy even if an affected device still shows a pending count.

If the warning names **attachment change 42**, use the position in the
attachment log (`media.sqlite`). Position 42 in the collection log can be
an unrelated grade. Only attachment transfers pause. Files installed before
that position remain available, and grades continue syncing. The
[Chrome repair test](test/media-recovery.test.ts) and
[iOS test](../mobile/modules/orbit-anki/tests/MediaRecoveryTests.swift)
cover a damaged recording between two pictures.

1. Keep all paired profiles and their queues intact. Update Orbit and choose
   **Retry sync**. A reader that doesn't understand a newer encrypted format
   can show the same warning as a reader that received damaged data.
2. If the same position fails again, check the endpoint and original pairing.
   Share the position and app version with the operator. Keep the key and
   collection contents private. The server cannot decrypt an edit to fix it.
3. Before any restore, stop the relay and preserve a separate copy of the
   whole server directory. Follow the [history recovery steps](#recover-from-a-history-mismatch)
   only with an intact copy that includes later accepted work. Never skip the
   failing position, patch live rows or discard a profile to silence the warning.
   Without a matching copy, preserve the data for manual recovery.
4. After repair, retry and verify the pending count drains. The [recovery test](test/replay-recovery.test.ts)
   shows a grade reaching both devices once even after a restart.

## Connect the apps

Run from the repository root. The first command opens the Mac copy of either setup.
The second command uses the phone folder from the sample pair only. Use separate terminals
and open the printed workspace URLs. Both use the same React provider as the desktop workspace.

```sh
ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/pair/mac/User 1" node apps/api/src/start.ts
ORBIT_WEB_DATA_DIR="$PWD/.orbit-data/pair/phone" node apps/api/src/start.ts
```

In a browser, choose **Start studying** or open a deck and select **Study deck**.
The local Node workspace must stay running. It owns the SQLite collection, so
you can grade, undo, resume and browse rated cards while the Rust host is down.
Reloading preserves saved grades and pending changes. Start a new session to
continue from the current queue. Opening a review in another tab retires the
previous tab's review and undo controls. With the relay offline, [other open tabs](test/tab-commits.test.ts)
still see saved decks, note changes and grades through the local workspace. If
another tab edits the answer you are reading, Orbit keeps the old face visible
and asks you to reveal the updated card before grading. The separate card info and note editor
windows during review are available in Electron.

Alternatively open the Mac copy in Electron.

```sh
ORBIT_DATA_DIR="$PWD/.orbit-data/pair/mac" pnpm --filter @orbit/desktop start
```

For [iOS](../mobile/README.md) use the [invitation flow](#join-from-another-device) above.
For the sample pair only, use a local Debug build. With the app stopped, copy the
`phone` directory as `Documents/Orbit Replica` in the app sandbox. The Debug build selects
this separate folder when it contains `orbit-sync.json`. The ordinary application support
collection stays untouched. The Release build ignores this Debug shortcut. A physical device
needs an HTTPS host reachable from the phone. Open a replica in just one process at a time.

Create a deck, edit a note or grade a card. Stop the server and keep studying. Restart the
server and observe the other device catch up. On Mac, Sync shows the cursor,
pending count, conflicts and the last successful sync time for this session. Anki account sync is disabled for linked replicas. Use a separate local profile
for AnkiWeb or collection replacement.

## Study offline and catch up

Once paired, you can review cards, edit notes and work with decks without the relay.
A successful grade commits the card schedule, review entry, deck counts and encrypted
outbox entry together. The outbox survives restarting Orbit. Opening a replica offline
uses its local state. There is no time-based expiry on queued operations.

The library stays quiet for quick saves. If ten changes are waiting or the queue
stays nonempty for ten seconds, it shows how many changes are saved on this
device. Each change counts one queued operation. A large import can count as
one change and a grade followed by undo counts as two. If access expires, the
recovery action takes priority. Attachment transfers have their own status.

On reconnect, Orbit uploads pending batches and reads from its saved cursor. The UI
can keep accepting changes while that happens. Only the matching committed echo clears
a queued operation. Keep the local profile and its credentials until changes reach
the other device. Unsynced work has no remote copy yet. Long backlogs require disk
space on both devices and the relay.

- Changes to the study-day start, learn-ahead window, new card order, day learning
  priority, FSRS, FSRS short-term steps, load balancing and both collection-wide
  daily limit rules sync through the encrypted log. Credentials, editor preferences,
  scripts, backup settings, time zone and current deck stay local. A remote change
  refreshes the scheduler before the next grade. Reviews already committed offline
  keep their recorded outcomes.
- Deck covers follow the deck ID through moves and renames. The iOS deck list and
  study overview use native versions of the chosen colors, scene, symbol and lettering.
  Mac and web can change covers. The iOS card browser can run saved searches from
  **Filter cards → Saved searches**. A saved search syncs its query, so the matches
  reflect the local collection and study day. Recent search history stays local.
- **Upgrade every replica before editing study sets, scheduling rules, covers,
  saved searches or flag labels.** Older clients cannot apply these encrypted rows.
  A fresh pairing starts with the owner's current values. Existing paired profiles
  import their own saved sets once on upgrade. For the other settings, existing
  devices publish subsequent changes only.
- Study set edits work offline. Each set has a stable ID. Two sets created with
  the same name show up separately, with a numbered suffix. A rename on one
  device and card additions or removals on another combine in server order.
  Membership uses note GUID and card ordinal. Missing references stay in the set.
  Saving a set leaves deck placement, suspension and review progress alone.
- Deleting a paired set hides it on all replicas. A late add or rename leaves
  it hidden. Open **Study sets → Recently deleted** within 30 days of the
  deletion timestamp to restore it with those edits. Device clocks affect this
  window. Expiration hides the restore control. It does not erase local rows,
  encrypted log entries or backups.
- Reviews of different cards count independently. A late answer from an earlier study
  day updates history and the card without consuming today's quota. Check the deck's
  available count, today's review count and study time, and the individual card history.
  The library counts ratings from the start of the local study day up to the next
  rollover. An answer dated tomorrow by a fast clock stays in the card history
  and enters the daily totals on its recorded study day. Local grades use the
  first available millisecond at or after the device clock. A future entry
  cannot hide a new grade from the session summary or disable its undo.
- Opening card statistics on an older build may have saved a last-review
  timestamp on just one device. When that device sends or receives a grade,
  [Orbit verifies the timestamp](test/review-cache.test.ts) against confirmed
  history. A matching timestamp alone won't block the accepted grade. A
  mismatched schedule still leaves the whole answer available for inspection.
- If different cards are graded in the same millisecond, the first accepted grade
  keeps its history timestamp. Later grades use the next free millisecond in server
  order. This lets Anki store each answer separately. Orbit preserves original times
  in the encrypted log. [Three-device tests](test/review-time.test.ts) cover recovery,
  concurrent answers, and undo before and after sync.
- If a sync changes the card you're reading, the reviewer keeps the visible face
  and replaces the rating controls. **Show updated card** opens the corrected
  question, **Continue review** opens the current queue, and **Finish review**
  closes a completed queue. Orbit checks the queue again when you choose the
  action. Waiting here adds no time to the next answer. This applies to a change
  in the note, card, note type, template, scheduling preset or collection-wide
  scheduling rules. Unrelated updates preserve the answer and timer.
  An edit to another note also skips the queue read unless it expires an
  undo step. The collection owner determines this locally after decryption.
  The relay never supplies this hint.
- If a peer removes the open deck, **Finish review** ends that queue. Orbit
  keeps the face you were reading on screen and disables its rating controls.
  Start another deck explicitly when you're ready.
- When a deletion wins before your offline grade, Orbit removes the affected
  card from the local queue as soon as it applies the deletion. Pending
  grades for that card stop contributing to history and deck totals at
  that point, even [partway through a large upload](test/large-review.test.ts).
  If you lose the connection again, Orbit keeps the encrypted
  work queued. Once the server's rejection arrives, the grade appears under
  **Compare changes**. It cannot bring back a deleted card.
- If two devices answer the same scheduled turn offline, the first valid answer in relay
  order counts. The competing transaction stays in the encrypted conflict journal.
  The [session summary](test/summary-browser.test.ts) lists answers saved for
  comparison separately. Open **Orbit Sync → Compare changes** to review them.
  Even if both devices chose the same rating at the same millisecond, the
  second session cannot undo the first device's grade.
- An unrelated edit or another card's review can arrive while you study. If the same
  turn is still valid, the app keeps it open. Undoing your grade preserves the other
  device's review, study time and deck rename. A change to the graded card itself
  expires that undo step. If an offline undo arrives after the next grade on that
  card, the server rejects the stale change and both devices keep the newer schedule.
- A deck rename keeps cards attached by deck ID. If separate deck IDs take the same
  case-insensitive name, the later one gets its ID in parentheses. Rename it normally
  on either device after catch-up.
- Adding a tag on the phone and removing a different tag on the Mac preserves
  both changes. Overlapping bulk additions keep one copy of each tag. If a
  removal missed a concurrent addition of the same tag, Orbit keeps the tag
  and saves the removal as a conflict. Remove it again after catching up to
  confirm that choice.
- Edits to separate fields on one note can merge. Conflicting edits to the same field
  retain an alternative for inspection. Keep backups during testing. The prototype
  still uses Anki's numeric identifiers, so independently generated IDs that collide
  can cause conflicts.

### Large deck imports

Upgrade every linked device before sending a large import. Older clients cannot
read fragmented operations. The existing relay accepts the new packets unchanged.

An import stays one pending change while its encrypted contents travel in pieces.
You can keep studying locally. Changes saved after the import wait behind it for
upload. Other devices can send their own edits during the transfer. The receiving
library shows the import only after all pieces arrive and the complete transaction
passes verification. A restart resumes from the last piece committed on that device.

On Mac, web and iOS the native engine verifies and decodes the assembled
operation on a background thread. For an accepted import consisting of new
notes, cards and decks with no prior versions, the collection owner stages
rows and version IDs in temporary tables. It yields between small batches
so you can grade or edit. The last transaction rechecks the collection,
resolves deck names and commits the new rows, versions and cursor together.
If a local edit overlaps the staged rows, the normal merge rules apply.
An interrupted preparation starts again from the saved encrypted pieces.

Leave space for those pieces, the queued transaction and temporary tables.
The full transaction still has to fit in memory. The final database commit
can briefly delay a local command, especially for mixed imports that modify
existing notes. Importing in smaller groups can help on devices with limited
memory.

### Compare saved changes

Upgrade all replicas together before recording a choice. Older builds cannot replay
the new resolution records. Open **Compare changes** in the deck library on Mac or
web, or tap the saved changes notice in the iOS library. This works with the relay
offline. The list shows ten unresolved changes at a time, newest first.

For one card, open **Card info** on Mac or web, or the card's **Review history**
on iOS. **Compare answers** shows the saved alternatives for that card, including
linked learning steps. The history count and study charts include only the
current answers. The card lookup stays on the paired device.

**Keep current** archives the alternative. **Restore retained** applies the version
shown in the comparison when Orbit can verify the replacement is safe.

- For a single note, compare the original, current and retained fields. Formatting
  appears as literal markup. A restore replaces the displayed fields together.
- If another device deleted a deck before a new offline note arrived, the
  comparison shows the saved fields. **Restore retained** adds the note and
  its new cards to the displayed default deck. The removed deck stays deleted.
  Orbit checks the available note type, field count, card templates, IDs and
  review history again when you choose. An incompatible change stays archived.
- For an import of new notes into deleted decks, the comparison shows totals
  and up to three first-field excerpts. **Restore retained** restores all the
  notes and their new cards together into the displayed default deck. Orbit
  checks every row, including those outside the preview. Any occupied ID,
  duplicate GUID or incompatible template blocks the whole restore. Mixed
  edits, schema changes and later offline reviews stay separate. An interrupted
  upload resumes after restart. Other devices see the import once it commits.
- For a competing saved search, compare the original, current and retained queries.
  Renaming checks the source and destination together. Review both names before
  restoring. A value marked **Removed** deletes that entry.
- For a simple competing review, compare the grade, time, interval and duration.
  If the phone answered Again and then Good while offline, those linked answers
  appear together in schedule order. **Restore retained** replaces the Mac’s
  competing answer with both logged attempts and the schedule after Good.
  **Keep current** archives both attempts. Both choices work offline.
- A restore is available only while the original winning schedule is current.
  Reviews of other cards, study time and separate flag changes survive the
  replacement. A later grade on this card prevents replacement. If another
  step arrives after you reviewed an earlier comparison, any unseen step
  remains available separately. Refresh a comparison that has changed.
- A comparison groups up to 64 directly linked, single-card answers. Longer
  sequences, forks and steps with additional effects can appear separately.
  A partial sequence without its original predecessor is comparison-only.
- Complex transactions, missing review history and incompatible note changes may
  only offer **Keep current**. Check the affected items and edit manually as needed.
  Attachment conflicts have a [separate recovery path](#attachment-sync).

Orbit saves the choice locally and queues it for the other devices. If the local
version changed while you were reading, refresh and compare again. If another
device already resolved the same change, the first accepted choice in relay order
stands. A restore that would overwrite a newer edit leaves the conflict open.
The encrypted journal keeps the original alternative after a decision. The
comparison screen only lists unresolved entries. Portable collection exports
omit this history.

## Attachment sync

Upgrade the relay and both clients together. Use a single Orbit process per replica.
A new invitation seeds the initial file hashes. A profile from before this feature
will enqueue its existing media on first use. Keep the profile’s private `orbit-media/`
folder with its database and `collection.media/` during backup and restore.

- The native scanner picks up additions, replacements and deletions in the top level
  of `collection.media/`, including unreferenced files. It skips dotfiles, links and
  directories. Keep unrelated files outside this folder. Folder watches on Mac and
  import notifications on iOS interrupt an idle poll. Periodic scans cover missed events.
- When a note's fields change, Orbit captures regular files already present under
  the local image, audio and video references Anki recognizes. It writes their bytes
  to a private `orbit-media/save-*.pack` file and flushes it once per transaction.
  Jobs in `orbit_media_jobs` commit with the note and its encrypted change. If saving
  the bytes or recording the jobs fails, the note edit rolls back. Repeated references
  share a copy. Within one open collection an unchanged file skips the copy.
- The media worker checks each saved range against its SHA-256 digest as it encrypts
  the chunks. A receipt in `state.sqlite` commits with the packets. Restarting between
  that commit and removing the job reuses those packets. The worker can recover a
  missing or damaged range from an identical working file. If neither matches, it
  keeps the jobs pending until the original bytes are restored.
- Keep staging files private, just like the local collection. They hold plaintext
  until the last job in the file has transferred to the encrypted queue. A crash can
  leave an unreferenced staging file. Orbit sends only encrypted packets to the relay.
  A later replacement or deletion is a separate change. The original version remains
  recoverable from the archive after replay.
- A remote note can arrive before its images. Missing or deferred files do not block
  an edit. References found only in templates, files written after the note commits
  and external changes still rely on directory reconciliation.
- During study, the scheduler prioritizes up to eight attachment references from the
  current note and the next two queued cards. Each filename retains its own order.
  Ordinary staging yields after 64 changed files or 2 MiB, finishing the current file
  first. This lets a new review take priority between batches.
- A missing attachment up to 960 KiB can appear ahead of the normal download cursor.
  The receiver authenticates every chunk, checks the name and digest, and only fills
  a missing file. It keeps the verified copy visible while processing older versions.
  An edit to that copy becomes an ordinary local change. Ordered replay still downloads
  and verifies those bytes again, so the optimization trades some bandwidth for latency.
  Larger incremental files and template-only references follow normal transfer.
  The [initial download queue](#first-open-and-offline-media) has its own checkpoints.
- A visible iOS card reloads its media view when a referenced file arrives. The desktop
  review frame retries images in place, preserving typed answers. Audio that was unavailable
  when the card opened may need a tap to replay.
- Readers see a complete file only after checksum verification. An interrupted transfer
  resumes at the last committed chunk. A zero-length file and a deletion are distinct.
  The latest completed transfer in relay order wins for simultaneous edits to one name.
  This does not rewrite references in notes.
- Local recovery data lives in `orbit-media/state.sqlite`. The `conflicts` table records
  `cursor`, `name`, `previous` and `incoming`. Each nonempty digest identifies a complete
  file under `orbit-media/<digest>`. An empty digest represents deletion. To recover
  a version, copy its bytes into `collection.media/` under a fresh name and update
  the note. The archive and relay currently retain history including deleted content.

## Who decides what

Orbit saves each edit on the device and displays it immediately. The Rust server
decides which versions become shared. A successful HTTP request confirms storage.
The device waits for the corresponding decision in the ordered log before
removing its pending edit. If that decision is on a later page, the device pulls
through the returned checkpoint without repeatedly uploading the batch.

While downloading older changes, a phone can send another grade as soon as
the server has stored its previous batch. The server still checks competing
answers in log order. Each device sends its own unsent queue in order, so
a large local upload or an incomplete import can still delay later grades.
[Recovery tests](test/live-writes.test.ts) cover a lost response, a restart,
a grade on an imported card and competing offline learning steps.

| Situation                                             | Server rule                                                                                                      |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Two answers to the same scheduled turn                | Accept the first proposal matching the schedule version. Return the other as a conflict for comparison.          |
| Concurrent additions of the same note GUID            | Check the same opaque key even across different row IDs. Retain the stale operation.                             |
| Edits to different fields of one note                 | Advance each field independently.                                                                                |
| Different tags on one note                            | Advance each changed membership independently.                                                                   |
| Only adding tags, including across several notes      | Apply additions in server order. Rebase the whole batch if any predecessor is stale.                             |
| Removing tags or editing tags together with content   | Check all declared versions. Reject the whole edit if any predecessor is stale.                                  |
| Competing edits to the same rich-text field           | Retain the stale transaction as a conflict. A later local edit based on the rejected version also conflicts.     |
| A new or moved card races deck deletion               | Honor the first compatible operation. Keep the stale one for comparison. A recreated deck has a new generation.  |
| Multiple additions to a deck                          | Allow concurrent additions. A later removal must account for all accepted additions.                             |
| Rename within the same parent or change one card flag | Rebase a single assignment onto the latest version in server order. Device clocks do not choose the winner.      |
| A save that only changes scheduling preferences       | Order each changed preference independently. The last assignment in server order wins for that key.              |
| A policy change saved with a preset or card update    | Check all declared versions together and keep a stale operation as one conflict.                                 |
| A single deck cover or flag label                     | Order assignments by deck ID or flag number. A later removal clears only that entry.                             |
| A saved search edit, deletion or rename               | Check each affected name's version. Retain stale operations for comparison.                                      |
| Restore a sequence of offline grades                  | Check the schedule version and all included decision IDs together. A stale claim rejects the entire replacement. |
| Two decisions about one conflict                      | Only the first matching decision advances its version.                                                           |
| Incomplete import                                     | Store the validated packet sequence. Decide the whole operation when its last piece arrives.                     |

The [server](../../packages/sync-engine/src/authority.rs) checks all declared versions before advancing any of
them. A rejected proposal advances the log cursor while leaving the accepted resource
versions intact. The [native core](../../packages/anki-core/native/src/sync/versions/resources.rs)
derives each resource ID from a keyed digest. The server sees operation IDs, equality
of resource IDs, predecessor links, write type, sizes and timing. It can recognize
transactions involving tag edits, distinguish pure additions and correlate repeated
changes. The server also sees a stable opaque ID per destination deck and
whether a write creates, references or removes it. A batch can reference
more than one deck. It does not receive the collection key, deck names, tag names, note text, ratings
or the actual schedule.

Each device verifies the authenticated write set before applying the decision.
Local checks still protect Anki schema constraints, deletion cases, deck name
collisions and dependent rows. A client cannot promote a rejected change to
accepted. An accepted version may still require local recovery if its contents
cannot safely be applied. The server cannot recompute a rating or verify that
an encrypted operation honestly describes its effects. Only pair trusted devices.

## Protocol and limits

- `POST /v1/sessions` requires the owner credential. `POST /v1/pair` requires an
  invitation. Both accept at most 1 KiB of JSON. A device generates its own random
  credential, keeps it through interrupted pairing and submits only a verifier
  when claiming an invitation. Only the original verifier can retry that claim
  within the invitation window. The relay stores SHA-256 digests of random bearer
  strings and records platform, issuance, approximate last activity and revocation.
  The owner credential and invitation cannot access the data routes directly.
- `GET /v1/objects/{digest}` requires the same bearer token as the log. Objects are
  addressed by SHA-256 of their sealed bytes. The encrypted manifest lists file names,
  byte lengths, plaintext hashes and ordered 1 MiB chunks. The original seed starts
  at zero. A [confirmed snapshot](#start-a-new-replica-from-a-confirmed-snapshot)
  carries a collection cursor, checkpoint and original manifest digest in `confirmed`.
  The invitation repeats that digest in `base`. Media still starts at zero. The manifest
  has an 8 MiB sealed size limit. A separate invitation key protects the manifest and
  chunks with AES-256-GCM. Keep this initial seed with every relay backup.
- `POST /v1/changes` accepts a bearer token and JSON `{protocol: 6, cursor, checkpoint, packets, wait}`. Each packet has
  a 96-bit hex ID and a body in lowercase hex by default. The response contains `head` and ordered
  `changes` with a cursor and server-issued `verdict` for each ID and body.
  The possible verdicts are `accepted`, `rebased`, `conflict`, `staged` and `legacy`.
  A protocol mismatch returns HTTP 426 with `Orbit-Protocol` set to the newest
  supported version. Protocol 2 servers omit this header. See the [upgrade
  procedure](#upgrade-a-linked-collection). Repeated IDs with the same bytes are safe.
  A conflicting ID yields HTTP 409. A transaction assigns contiguous cursors and
  wakes waiting readers after commit. Polling is optional.
- Each stream’s `checkpoint` is the lowercase hex SHA-256 chain through
  `cursor`. Start with 32 zero bytes. Hash the previous 32 raw bytes followed
  by the packet's 24 ASCII hex ID characters. Only the final piece of a split
  collection operation contributes two IDs. Append those IDs in lexical order
  with no separator. Every media chunk contributes a single ID.
  Each response to a checked request includes `checkpoints: {end, head}` for
  the last row in this page and the tip of the log. A request relying on an
  earlier upload ahead of its read cursor also sends `receipt: {cursor, checkpoint}`.
  The server checks both positions in one transaction before writing.
  A missing position or differing digest returns HTTP 412. See
  [history recovery](#recover-from-a-history-mismatch). Older clients omit
  the checkpoint and receive HTTP 409 for a cursor beyond the server head.
- A collection client can request the next page while committing the current
  page. This read contains no packets and never waits for future writes.
  The request cursor is a read offset. Only a device's local transaction
  records what it has applied. The [server](../../packages/sync-engine/src/log/page.rs) bounds the
  response at the head of its transaction and counts the expanded bytes of
  newly accepted echoes without loading those bodies again.
- Collection and media clients can request smaller responses with
  `Orbit-Accept-Packets: base64`. A supporting server adds `"encoding":"base64"`
  to the JSON page and uses standard padded Base64 for every full body, including
  preview entries. Echoes still refer to the exact bytes in this request. The
  separate initial snapshot downloads are already binary.
- Uploads start in hex. After the server confirms support, the next request may
  include the same top-level `encoding` field and Base64 packet bodies. The
  request field determines how to decode uploads even if a proxy strips the
  response preference. A failed exchange resets negotiation. Retrying across
  a server downgrade preserves IDs, ciphertext, versions and fragment boundaries.
  The relay checks the 8 MiB limit on the request and on expanded packet bodies
  before making any decisions. It stores the same hex log for all clients.
- An encrypted `RP` identifies a [Protocol Buffers review](../../packages/anki-core/native/src/sync/review_packet.rs).
  It carries a single history row, both card schedules and the counter changes
  for up to 32 decks. The reader checks the canonical encoding, expands rows
  in the original journal order and verifies the ordinary schedule claims.
  Larger payloads over 4 KiB, deck description references and compound edits
  such as sibling burials keep the JSON path. The relay sees the same opaque
  version claims and ciphertext envelope in either case.
- An encrypted `G` before the optional review marker identifies writes that
  claim each nonempty note GUID introduced or released. The client derives
  an ordinary resource key from the GUID using the collection key. The
  server sees repeated use of the same key within a collection. It compares
  versions without receiving the GUID or note text. Peers recompute the keys
  before applying changes. Historical unmarked packets replay with their
  original claims. This check arbitrates concurrent writes and does not
  deduplicate existing notes or enforce a unique index on the seed.
- Version 3 adds [deck checks](../../packages/sync-engine/src/authority/containers.rs) before the ordinary
  claims. The prefix contains two big-endian 32-bit counts for ordinary claims
  and deck checks respectively. Each check contains one byte for reference
  (0), creation (1) or removal (2), a keyed 128-bit ID and a 96-bit expected
  version. Entries sort by ID. Reference checks compare the last creation ID.
  Creation and removal compare the accumulated version. Starting at the zero
  seed, advance it with the first 12 bytes of SHA-256 over the concatenated
  lowercase hex strings of the previous version and the accepted operation ID.
  A removal closes the generation. An unfinished fragment cannot advance it.
  The [native client](../../packages/anki-core/native/src/sync/versions/containers.rs)
  verifies the declared references against the decrypted rows before replay.
- Version 5 adds a replacement check (3) for field layouts. Version 6
  uses the same two counts for combined preset, deck and layout writes.
  It requires at least one ordinary claim and permits zero guards for
  a preset-only edit. A preset assignment checks both the destination
  and the deck being edited. Creating and assigning a new preset in
  one transaction requires only one creation check for that preset.
- The operation header carries a sorted set of opaque 128-bit IDs and their expected
  96-bit parent IDs. All-zero parent means the seeded version. AES-GCM authenticates
  this header alongside the schema and encrypted changes. The core seals an
  operation once with a random ID. When its hex body exceeds
  240 KiB, it sends [authenticated fragments](../../packages/anki-core/native/src/sync/fragments.rs).
  A fragment carries the operation ID, index, total length and ciphertext range.
  An HMAC-SHA256 tag under a key derived with `Orbit/parts/v1` authenticates the
  header and range. Its first 96 bits form a stable packet ID for retries. The
  relay can associate pieces of an operation. Each piece advances the cursor.
  The final piece determines the operation's order relative to concurrent edits.
- `POST /v1/media` uses the page format without `protocol` or `verdict`, with a separate
  SQLite log, cursor and checkpoint. Each packet seals a file header and up to 120 KiB of bytes
  with AES-256-GCM. Both key derivation and authenticated data use the domain
  `Orbit/media/v1`. The host can observe packet sizes and timing.
- With an empty, non-waiting media pull, `Orbit-Seed` can request the next
  encrypted object by digest. The server sends that binary object only if
  the response would otherwise have no changes or preview. It echoes the
  digest in the header. This reply cannot advance the cursor. Older relays
  send JSON and clients use the original authenticated object GET instead.
  This exposes which ciphertext a device requests and when. Keep the
  header and object paths out of access logs.
- Optional `Orbit-Media-Index` and `Orbit-Media-Want` request headers enable early
  reads. An index record contains a 32-character hex label, a 24-character random
  transfer ID and a completion digit per submitted packet. Labels are the first
  128 bits of HMAC-SHA256 over the filename with a collection-specific key derived
  under `Orbit/media/lookup/v1`. The request lists up to eight labels in priority order.
  The relay can associate revisions and lookups for the same filename. It cannot
  read filenames, plaintext hashes, card fields or file bytes. Keep these headers
  out of access logs. An unindexed upload suppresses previews of older files.
  The optional `preview` array carries one transfer of up to eight packets and never
  changes a cursor or counts as an acknowledgement. A device that shows a
  preview saves the head and its fingerprint with the local install intent.
  The next request includes that `receipt` until ordered replay reaches the
  saved head. This catches a restore that loses a file shown ahead of its
  turn. Previews shown before upgrading have no such receipt.
- Standard requests accept 64 packets and pages target 256 KiB. Collection clients
  advertise `Orbit-Delta: 1`. A relay that supports this extension replies with
  `delta: 1`, can return up to 256 entries immediately, and accepts subsequent
  uploads of up to 256 packets. The target for a negotiated page is 512 KiB
  of expanded ciphertext. Full-size fragments retain the 256 KiB target. After
  a failed request the client retries at the standard limit. Media stays on
  the original limits. The service limits request bodies to 8 MiB and accepts
  up to 16 simultaneous collection and pairing requests, 16 media and object
  requests and four operator requests. A stalled bucket cannot occupy the
  slots needed for grade uploads or device revocation.
- In a negotiated response, `echo: true` replaces the body of a packet just
  submitted by this request. The relay checks duplicate bytes before returning
  a receipt. The caller restores the exact bytes from that request by ID and
  verifies them as usual. A later read or another device still gets the full
  ciphertext. Every entry retains its ordered cursor and server verdict.
- The prototype trusts the relay's ordering and all paired devices.
  In-place key rotation, individual packet signatures, whole-directory quotas, automatic history pruning and independent security review remain outstanding.
- Replication covers captured schema-18 rows including cards, notes, revlog, decks, tags,
  note types and deck presets. Concurrent edits to different note fields can merge. Conflicting
  operations are retained as encrypted alternatives. The native `OrbitSync` action
  `inspectConflicts` pages through unresolved entries. The diagnostic `conflicts`
  action includes archived changes among the latest 50.
- Undo and redo are session-local. After a visible remote change, the native core keeps
  consecutive safe review steps at the top of each stack. It stops at a changed card,
  note or history row, an incompatible deck change, or a more complex operation such as
  leech tagging. Template, preset and scheduling preference changes clear the stack. A clean upload receipt
  leaves it untouched. An undo is a new encrypted write subject to server version checks.
- Time Machine and recent unsuspensions stay local. The [writer audit](test/writers/README.md)
  covers native SQL edits, database repair and common scheduler operations.
  External SQLite connections lack the paired owner's capture hooks. Keep them
  read-only. Export a copy to change Anki schema versions. In-place conversion
  of a linked profile stops before changing its tables.
- Local grade acceptance requires a committed native transaction. The long poll, retry and
  foreground lifecycle run in the [JavaScript client](../../packages/sync-client/README.md).
  The relay sees sizes, timing, opaque operation IDs and order. Local profile files remain
  readable by their owner.

## Verify

To repeat the [next branch checks](../../.github/workflows/sync.yml) locally,
use an Apple silicon Mac with Node 24, the workspace dependencies, stable Rust,
`protoc`, Xcode with an iPhone simulator, CocoaPods and Chrome in Applications.
Run these commands from the repository root. Use a simulator you can dedicate
to the temporary pairing test.

```sh
rustup target add aarch64-apple-ios-sim
xcrun simctl list devices available
pnpm check
ORBIT_SYNC_SIMULATOR="<iPhone UDID from the list>" bash apps/sync/verify-mac.sh
```

The [script](verify-mac.sh) builds the release relay, native engine, client
and web workspace. It runs the server tests, launches temporary loopback
servers and opens disposable profiles in Chrome, Electron and the iOS test
host. Keep the simulator available until the Mac verifies the returned
review history and files. The separate Anki sync checks use a local test server.

### Verify sync in the packaged Mac app

After the release relay and workspace builds, run the desktop checks alone with

```sh
pnpm --filter @orbit/desktop package:mac
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
ORBIT_TEST_PACKAGED="$PWD/apps/desktop/dist/Orbit.app/Contents/MacOS/Orbit" \
  ORBIT_SYNC_DESKTOP=1 ORBIT_SYNC_BROWSER= node --test --test-concurrency=1 \
  apps/sync/test/{local-only,stalled-study,review-window,desktop-account}.test.ts
```

The [launcher](test/desktop.ts) checks that Electron loaded the app inside
the bundle. The two Chrome-only variants are skipped here. Each desktop
test uses a temporary profile. The [restart check](test/stalled-study.ts)
verifies four pending changes on disk, then checks the other replica for
one surviving grade and the renamed deck. A rename in the other direction
must appear in the running app and its database.

The [account check](test/desktop-account.test.ts) uses a virtual passkey
in Chrome. It simulates unavailable secure storage in the ad-hoc signed
bundle and checks the session stays in memory. This avoids requesting
access to an existing Keychain item. Verify persistence with the signed
distribution build separately.

### Additional compatibility checks

The [archive compatibility test](test/export.test.ts) and
[scheduling comparisons](test/scheduling.test.ts) run the unmodified Anki
Python backend when the project's `.venv` exists. Run `uv sync --frozen` first or
set `ORBIT_STOCK_ANKI_PYTHON` to a Python environment with the locked Anki wheel.
CI sets this path explicitly so a missing Anki installation fails the test.
The app and relay run without Python.

Run `node apps/sync/benchmark-stock.ts` from the repository root to compare
1,000 direct FSRS grade and undo cycles across the unmodified wheel, local
Node and paired offline Node. The simulator command below also compares
paired Swift timings with a separate stock run. Both checks verify the
card, review log and deck totals before reporting latencies in milliseconds.
See [timing boundaries](../../docs/sync-measurements.md#direct-comparison-with-unmodified-anki).

To exercise the Swift actor and Rust bridge on a Mac without a simulator,
build the Node addon and Rust relay as above, then run

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" \
ORBIT_SYNC_SWIFT_HOST=1 node --test apps/sync/test/swift-host.test.ts
```

The [host runner](../mobile/test-swift-host.sh) compiles the native
library for Swift and runs the Swift package in release mode. The Node
test requires the stock wheel and a report for every scenario. It fails
if Swift silently skips the comparison. The timing output identifies the
host as `macOS` or `simulator`. Run the simulator suite below to exercise
the iOS runtime and Keychain with a test app identity.

Both runners use the [same exchange](test/swift-exchange.ts). Node hands
Swift a disposable invitation over loopback. Swift downloads the encrypted
collection from the Rust relay, applies changes and sends edits back. Node
checks its own collection after receiving those edits. The host script sets
`ORBIT_HOST_TESTS` for SwiftPM on macOS so temporary keys live only in that
process. Reopening a profile here tests account lookup within a run. It
cannot prove the keys survive an app restart.

Each scheduling case starts with identical cards on every device. The
[reference runner](test/scheduling/stock.py) grades its own copy using the
same tap time and reading duration. The [Swift test](../mobile/modules/orbit-anki/tests/SchedulingParityTests.swift)
checks the Mac's grade and undo separately, then grades a fresh copy on iOS
for FSRS, filtered study, preview and an overnight learning step. A custom
scheduling script stays on the Mac. The phone receives the resulting
interval and card data. To rerun just these checks after the builds above,
use the same Python environment and run

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" \
ORBIT_SYNC_SIMULATOR="<iPhone UDID>" \
node --test apps/sync/test/{scheduling,ios}.test.ts
```

The final [commit tests](test/commit/run.sh) build two dedicated writers in
`packages/anki-core/.cache/commit-probe`. Each writer stops itself with
`SIGKILL` during a grade. The parent checks for a marker from the exact
[SQLite callback](../../docs/sync-walkthrough.md#what-if-the-app-dies-while-saving-the-grade),
reopens the profile and synchronizes with a second copy. After an ordinary
Mac and simulator build, rerun only these tests with
`ORBIT_SYNC_SIMULATOR="$SIMULATOR_UDID" bash apps/sync/test/commit/run.sh`.

### Mobile grade and note timings

Run the [native workload](benchmark-mobile.ts) from the repository root
after building the Node addon. It generates a disposable database with
500 decks, 100,000 cards and one million earlier reviews. The first run
uses the release Swift host on macOS.

```sh
node --test apps/sync/benchmark-mobile.ts
```

For physical devices, complete Xcode setup, install the Rust
`aarch64-apple-ios` target and use a connected development device with
a configured signing team. Repeat on iPhone and iPad. Record the model,
OS, display refresh rate and power mode with each result.

```sh
ORBIT_TEST_DEVICE="<device UDID>" DEVELOPMENT_TEAM="<team ID>" \
  node --test apps/sync/benchmark-mobile.ts
```

The device command builds and installs a separate Release test host.
It embeds only the generated fixture. The [Swift test](../mobile/modules/orbit-anki/tests/MobileReceiptTests.swift)
copies it into two temporary profiles, first local and then paired offline.
After loading the first question it grades 1,000 different cards, requesting
the next question immediately after every grade. It checks that all 1,001
card IDs are distinct and each new front contains the fixture text. It then
edits each graded answer, reopens each profile, matches the saved answers
to the graded cards and verifies the queue. A missing timing fails the run.

Both `grade` and `next` start when the Swift grade call begins. The first
ends at the durable receipt and the second when the next card returns with
its question HTML. Do not add them together. The `note` timer covers only
the save call. Run the command twice per device for separate launches.
These measurements exclude the React Native bridge, paint, input feedback and network.
Use the [release workload matrix](../../docs/sync-engine.md#budgets-to-test)
for those separate measurements.

### Packaged iPhone review

The Swift test host above exercises the native bridge. To also run the
[React Native screens](test/mobile-ui/StudyTests.swift), build the release
relay and Node bridge as above. Generate the Expo workspace if needed.

```sh
(cd apps/mobile && pnpm exec expo prebuild --platform ios --no-install)
(cd apps/mobile/ios && pod install)
bash apps/sync/test/mobile-ui/run.sh
```

This requires the iPhone 17 simulator device type and an installed iOS
runtime. It builds a Release simulator app with an embedded Hermes bundle.
The [driver](test/mobile-ui/study.test.ts) creates its own simulator, installs
the app and provisions a throwaway replica using the existing manual test
format. It removes that simulator after the test. No invitation, account,
Metro server or existing app data is needed. Rerun with `--skip-build` only
when reusing the same binary.

[The shared scenario](test/stalled-study.ts) accepts connections and leaves
them unanswered. Each UI renames a deck and completes a grade, undo and second grade.
Inspect the database after closing the app. Four pending operations must
represent one visible grade. After restart, the Rust relay takes over the
same port. The Mac must receive the rename and one grade, and a subsequent
Mac rename must appear in the open library. The [Chrome and Electron tests](test/stalled-study.test.ts)
use the same queue and database assertions.

### Smaller runs

For a smaller run, choose the relevant commands below. The Node tests
default to the debug relay built by the sync-server test script. To reuse
the release relay, export `ORBIT_SYNC_BINARY` as shown below first.

```sh
pnpm --filter @orbit/sync-client test
pnpm --filter @orbit/sync-server test
ORBIT_SYNC_BROWSER=1 ORBIT_SYNC_DESKTOP=1 node --test apps/sync/test/*.test.ts
ORBIT_SYNC_SIMULATOR="$SIMULATOR_UDID" node --test apps/sync/test/ios.test.ts
ORBIT_TEST_ELECTRON="$PWD/apps/desktop/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron" node --test apps/sync/test/{review-window,stalled-study}.test.ts
node apps/sync/benchmark.ts
node apps/sync/benchmark-attachments.ts
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
node apps/sync/benchmark-import.ts
node apps/sync/benchmark-backlog.ts
ORBIT_SYNC_REVIEWS=1 node apps/sync/benchmark-backlog.ts
pnpm --filter @orbit/web build
node --test apps/sync/benchmark-review.ts
```

### Replay an offline failure

The [three-device test](test/offline-scenario.test.ts) uses real native collections
and a local Rust server. A seed chooses the order of offline actions, uploads,
partial replies and final downloads. The [reference model](test/offline-scenario.ts)
predicts a winning grade, the merged note fields and the deck title before
reading any server decision. Every round also checks the retained alternatives
and compares schedules and daily counters across all three devices.

One seed exercises three rounds of eleven collection changes each. For
positions 1 through 9, a [second reader](test/replay-prefix.ts) starts each
time from the same snapshot, replays through that position in batches and
reopens. At positions 10 and 11, the writers [add and remove a note and its
recording](test/offline-attachment.ts) and finish both sync queues. The
[comparison](test/convergence.ts) reports the first mismatched group of
rows and its collection position. For example, a failure in `schedules`
with matching `reviews` means the saved answers agree but at least one
card has different scheduling data or deck membership.

The normal test suite runs three seeds. If a failure reports seed 4083,
repeat that ordering with the following command after building the server.

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" \
  ORBIT_SYNC_SEEDS=4083 node --test apps/sync/test/offline-scenario.test.ts
```

Use comma-separated unsigned 32-bit numbers for a longer run. Explicit seeds
print each round's actions. The seed controls the simulation and leaves real
keys, timestamps and database IDs fresh. The test simulates lost responses by
choosing where to stop replay. It doesn't require an unreliable network.

### Benchmark coverage

The attachment benchmark measures native note saves with changed files and repeat
text edits against the same assets. It excludes fixture writes, encryption on the
media worker and network time.

The optional browser tests need Chrome and the built web app. The standalone
review test uses two tabs, grades offline, reloads and checks the other replica's
history after reconnecting. It also checks keyboard grading and an incoming
review while the answer is visible at a narrow width. The review window
test uses that build and the Mac Electron executable with an isolated profile.
It checks the original answer survives a remote edit, template change, grade
and queue completion, and that shortcuts cannot submit a stale grade. Set `ORBIT_SYNC_SIMULATOR` to
an available simulator UDID for a Mac edit and iOS grade round trip. Install CocoaPods
via Homebrew or make the `xcodeproj` gem available to Ruby. The test generates an isolated
simulator app under `.build` so the [mobile engine suite](../mobile/README.md) can exercise
Keychain. A one-use loopback URL delivers a temporary invitation. The simulator downloads
the encrypted database and media from the relay, grades during a partial transfer,
resumes the file and sends another attachment back. It also saves a note with a
new audio reference and overwrites the file before upload. The Mac verifies the
saved version and the replacement.

The [keyboard benchmark](benchmark-review.ts) uses installed Google Chrome,
the production web bundle and disposable profiles. It checks every prompt,
answer and local grade. By default it runs 16 grades per condition with and
without motion. To collect 1,000 reduced-motion observations per condition
across independent launches, run the following after building the web app
and release relay.

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" \
ORBIT_REVIEW_LAUNCHES=5 ORBIT_REVIEW_TURNS=200 \
node --test --test-name-pattern='review .* reduced' apps/sync/benchmark-review.ts
```

Set `ORBIT_REVIEW_LARGE=1` to study mature review cards in the same
500-deck, 100,000-card, million-review workload used for navigation.
The runner builds a closed baseline for each condition and copies it for
each launch. It suspends one card so incoming note edits stay outside the
study queue. The `grades` workload adds a separate deck with 10,000 cards
for remote grades. The baseline history ends a week before the run, so
the peer can verify the history count separately from every new grade.

Each launch opens a fresh profile, worker and browser. The benchmark pools
individual samples before computing percentiles. Check `missingFeedback`
alongside `feedbackFrame`, which can only time visible selections.

The [receipt timer](test/grade-receipts.ts) and [frame timer](test/grade-timing.ts)
use separate clocks. Read their percentiles independently.

- `dispatchToReceipt` starts just before Playwright dispatches the grade key
  and ends when the local worker returns the saved grade. This includes
  automated input, the local HTTP bridge and the worker round trip. It
  gives an upper bound on keydown to local commit. No relay reply is
  required. Each sample must have exactly one matching worker receipt.
- `ownerRoundTrip` covers the part from sending the scheduler command to
  receiving its reply, including time spent waiting for the owner.
- `feedbackFrame` and `ready` start at the browser keydown event. They
  measure a visible selection and a usable question respectively.
- `longTasks` counts all long tasks reported by Chrome during the study
  loop, including time between grades. `longestTask` is in milliseconds
  and is null when the observer saw none. The observer cannot identify
  which operation caused a stall.
- Metrics with the `replay` prefix include only grades issued while the
  cursor was partway through the backlog. The long task counts always
  cover the entire loop.

| Condition    | What happens during study                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `local`      | Open a collection without pairing.                                                                                                                             |
| `healthy`    | Delay traffic by 25 ms per direction. Verify every answer on the peer.                                                                                         |
| `offline`    | Stop the relay, grade offline, restart the owner and reopen the app. Reconnect with the next answer visible and verify all grades on the peer.                 |
| `stalled`    | Accept requests without replying. Check that study continues and all grades stay queued.                                                                       |
| `storm`      | Disconnect up to four times per launch. Check queued grades, signal reconnect eight times per outage and verify the exact prompts graded on the peer.          |
| `lost-reply` | Delay traffic by 1 s per direction and discard the first successful grade response. Check the retried operation ID and verify one answer per card on the peer. |
| `catch-up`   | Replay 10,000 edits to a later note.                                                                                                                           |
| `grades`     | Replay 10,000 grades in a separate deck tree.                                                                                                                  |

In the [offline restart check](test/review-restart.ts), the local API stays
available and the relay restarts at its original address. A new browser
context resumes study before reconnect. The first answer submitted after
reconnecting is checked separately and excluded from the timing samples.

By default the two replay workloads deliberately pace incoming pages to overlap study.
`during` counts presses after the first applied page and before the end of
the original backlog. `replayReady` and `replayFeedbackFrame` report just
those presses. The overall distributions include presses while waiting
for the first page. After timing, the browser finishes syncing at full
speed. The runner checks every new answer on the peer, closes the reviewer
and reopens its collection to compare schedules, contents and history.
Use the [reconnect benchmark](#reconnect-benchmark) for throughput. See
[measurements](../../docs/sync-measurements.md) for timing boundaries.

### Keyboard grading during a bandwidth-limited reconnect

For `catch-up` and `grades`, replace artificial page delays with a
[loopback proxy](test/relay-latency.ts) that shares 20 Mbps per direction
across all reviewer connections and adds 25 ms each way.

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" \
ORBIT_REVIEW_RECONNECT=1 ORBIT_REVIEW_LAUNCHES=17 ORBIT_REVIEW_TURNS=130 \
node --test --test-name-pattern='review catch-up reduced' apps/sync/benchmark-review.ts
```

The [clock](test/review-reconnect.ts) starts at release of the waiting sync
request on the first answer. `firstPageMs` and `backlogMs` end at the local
owner's first applied page and original 10,000th change respectively.
Increase turns if grading finishes before drain. Add launches if `during`
falls short of 1,000 grades. The peer and restart checks still run afterward.

The native benchmark calls the review scheduler on a temporary 500-deck,
100,000-card collection. It includes validating the issued turn and recording
a durable receipt for each paired grade. After 1,000 grade and undo cycles,
it verifies that each ticket still identifies its own queued operation. It compares
local, offline capture and capture while staging 4,096 attachments. The overlap count
shows how many grade calls began before the staging callback. A separate offline
run adds a 100 KB description before capture and reports the largest queued
grade or undo body in bytes. Each sync sample reads the owner's local change
notifications after every grade and undo. These timings exclude UI and network latency.

Build the release server before running the import benchmark. It imports 8,000
notes and measures the native sender and receiver over the same server-issued
packets. The elapsed figures include background decoding and yields. The
owner figures measure individual calls during which the collection cannot
serve a local command. Each summary reports p95 and maximum before the final
call, then the final call separately. These timings exclude network waits
and React rendering.

### Pairing benchmark

```sh
ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync" node apps/sync/benchmark-pairing.ts
```

This compares two fresh profiles joining the same 10,003-card database and
128 synthetic 256 KiB attachments. Each request adds 50 ms of simulated
round-trip latency and 20 Mbps response bandwidth. Timings start at invitation
claim and include local database verification, open, scheduler lookup and
the first durable grade. The benchmark then prioritizes the last filename,
verifies all 32 MiB against the sender, and checks for accidental uploads.
The first audio measurement is file availability after a manual priority
request. It excludes playback, UI rendering and mobile hardware.

### Live peer updates

Use a release relay, the production web build and Chrome. Run each condition
twice to measure 1,000 changes across two independent browser launches.

```sh
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
pnpm --filter @orbit/web build
for mode in grade rename; do
  for run in 1 2; do
    ORBIT_PEER_MODE="$mode" node --test apps/sync/benchmark-peer.ts
  done
done
```

[The benchmark](benchmark-peer.ts) uses temporary profiles. It checks the
visible review total or the exact new deck title after every change, then
verifies the two cursors and both queues before making the next edit. Set
`ORBIT_PEER_SAMPLES=10` for a smoke test. See the [Mac measurements](../../docs/sync-measurements.md#visible-peer-updates)
for timing boundaries and limitations.

### Reconnect benchmark

The backlog benchmark runs two sequential measurements against the release
Rust server. It times a device uploading 10,000 offline operations through
their ordered acknowledgements, then another device catching up to the same
checkpoint. Use `ORBIT_SYNC_REVIEWS=1` for 10,000 separate cards or leave
it unset for 10,000 revisions to one note. `ORBIT_SYNC_REVIEW_CACHE=1` selects
the review workload and opens statistics for every imported card on the reader
before linking it. This reproduces a pre-upgrade timestamp on each card.
Fixture generation is excluded from reconnect timing.
Add `ORBIT_SYNC_HEX=1` to compare
identical delta windows with hex transfer. `ORBIT_SYNC_BASELINE=1` disables
both the delta and Base64 extensions while retaining the same native apply code.
To isolate the effect of overlapping downloads with local writes, compare
the following runs against the same release server.

```sh
export ORBIT_SYNC_BINARY="$PWD/apps/sync/target/release/orbit-sync"
ORBIT_SYNC_REVIEWS=1 ORBIT_SYNC_SERIAL=1 node apps/sync/benchmark-backlog.ts
ORBIT_SYNC_REVIEWS=1 node apps/sync/benchmark-backlog.ts
```

Compare the reader's elapsed time, wire bytes and grading delays. To isolate
uploads instead, run with `ORBIT_SYNC_SERIAL_UPLOAD=1` and compare the
author against the default. With upload overlap enabled, a device can
submit one more durable batch while it applies the previous batch's ordered
decisions. The server still orders each batch before the next is sent.
The benchmark verifies full convergence after both phases, including the
grades made during catch-up. Bytes at the original checkpoint can include
an in-flight upload of newer grades.

Set `ORBIT_SYNC_WAIT_FOR_ECHO=1` to compare a reader that waits for its
earlier uploads to replay before sending new grades. `liveGradesStored` and
`liveGradesWaiting` count HTTP storage receipts and outstanding grades when
the original backlog clears. `receipt` measures time from local grade commit
to the successful upload response across **all** timed grades, including
those still waiting at that checkpoint. An upload can include multiple grades.
`drained` includes the remaining time to replay this device's decisions.
The simulated bandwidth limit applies per request. The reader may have
one upload and one read in flight together.

The native owner spaces automatic [SQLite WAL checkpoints](https://sqlite.org/wal.html)
at 3,072 pages on linked collections using the default interval. At 4 KiB per page
this targets roughly 12 MiB of log growth between checkpoints. A large commit or
active reader can allow more growth. Anki's synchronous setting stays unchanged.
Set `ORBIT_SYNC_CHECKPOINT_PAGES=1000` to compare the SQLite default in disposable
benchmark profiles. Compare the number of owner calls over 4 ms, p95, p99 and
maximum times together. Less frequent checkpoints can make individual pauses longer.
[Crash tests](test/crash-recovery.test.ts) stop a live writer after a local grade
and again after a server commit with the receipt still outstanding. Both cases
reopen and reconcile the original operation ID.

A fetch wrapper adds a 50 ms round trip plus 20 Mbps transfer time for the
JSON bytes in each direction. The benchmark schedules a grade and undo every
100 ms on a separate card per device. The grade interval starts at the intended
timer deadline and ends after the local write. It includes timer delay and
scheduler lookup. The save measurement covers just the native answer call.
The owner measurement times each native sync apply call before it yields.
After the timed intervals both queues drain, and the benchmark checks history,
conflicts and final state. This measures native work with simulated network
delay. It excludes UI rendering and does not emulate mobile hardware.
