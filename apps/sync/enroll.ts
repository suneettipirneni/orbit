// Pairing gives two devices the same starting point. Imagine trying to
// sync a rename of deck 17 onto a phone where deck 17 is a different deck.
// Copying the starting database first makes those identities meaningful.
//
//   existing profile -> separate working copy -> encrypted seed for peers
//         |                     |                          |
//   stays untouched       first replica              new replica
//                               +---- ordered log ---------+
//
// Changes made after this copy travel through the log. The original
// profile is still separate, so it cannot submit the same edits through
// both Orbit and Anki sync.

import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { credential, provision } from "./pairing/grants.ts";
import { endpoint } from "./pairing/format.ts";
import {
  stageDatabase,
  confirmedMedia,
  type RotationSource,
} from "@orbit/collection/native/replica";
import { stageMedia } from "./pairing/source.ts";
import { publishSeed } from "./pairing/publish.ts";

// Enrollment always forks into a new, private root. Never grant the old
// profile a second sync provider or turn an incomplete copy into an invite.
export async function enroll(
  source: string,
  root: string,
  url: string,
  rotation?: { source: RotationSource; verify: () => Promise<void> },
) {
  if (basename(source) !== "collection.anki2")
    throw Error("Select the profile's collection.anki2 file.");
  const config = {
    url: endpoint(url).href,
    token: randomBytes(32).toString("hex"),
    key: randomBytes(32).toString("hex"),
  };
  await mkdir(root, { mode: 0o700 });
  try {
    // The destination may be inside a checkout. Keep credentials, media
    // and even an interrupted scratch copy out of accidental git adds.
    await writeFile(join(root, ".gitignore"), "*\n", { flag: "wx" });
    const scratch = join(root, "scratch.anki2");
    const mac = join(root, "mac", "User 1");
    const relay = join(root, "relay");
    await mkdir(mac, { recursive: true, mode: 0o700 });
    await mkdir(relay, { mode: 0o700 });
    const expected = rotation && confirmedMedia(dirname(source), rotation.source);
    const counts = await stageDatabase(
      source,
      scratch,
      join(mac, "collection.anki2"),
      config.key,
      rotation?.source,
    );
    await rm(scratch);
    await rm(join(root, "scratch.media"), { recursive: true, force: true });
    await rm(join(root, "scratch.media.db2"), { force: true });
    const media = await stageMedia(
      join(dirname(source), "collection.media"),
      join(mac, "collection.media"),
    );
    const invite = await publishSeed(
      mac,
      relay,
      { ...config, token: credential() },
      rotation && expected ? { confirmed: expected, previous: rotation.source } : undefined,
    );
    // A second owner could resume transfers while a large library is
    // being copied. Check again before creating any usable credentials.
    await rotation?.verify();
    const options = { mode: 0o600, flag: "wx" };
    provision(root, config.url, config.token, undefined, invite);
    // Keep the pairing key with the device credentials. Even the original
    // publisher may need a private recovery download after an external deletion.
    const link = media
      ? { ...config, seedKey: Buffer.from(invite.secret, "base64").toString("hex") }
      : config;
    await writeFile(join(mac, "orbit-sync.json"), JSON.stringify(link), options);
    const invitation = join(root, "join.orbit");
    await writeFile(invitation, JSON.stringify(invite), options);
    return { mac, relay, invitation, counts: { ...counts, media } };
  } catch (error) {
    // mkdir above was exclusive. Nothing in this root predates our attempt.
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

if (import.meta.main) {
  const [, , source, root, url] = process.argv;
  if (!source || !root || !url)
    throw Error("Usage: node apps/sync/enroll.ts collection.anki2 NEW_DIRECTORY RELAY_URL");
  console.log(
    "Created a private Orbit copy. Keep join.orbit secret.",
    await enroll(resolve(source), resolve(root), url),
  );
}
