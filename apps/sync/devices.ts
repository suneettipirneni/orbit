// These commands control which installations can reach the relay.
// The owner keeps a private credential for these actions. A new invite
// has its own random secret and permits one installation to register.
// Only a fingerprint of that secret is needed to list the invitation.
// A lost response can mean the grant already exists, so preserve the
// original invitation file and check its status before issuing another.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { credential, manage, verifier, type Owner } from "./pairing/grants.ts";
import { generation } from "./pairing/membership.ts";
import { objectId, type Invite } from "./pairing/format.ts";

export async function devices(root: string, action: string, arg?: string, snapshot?: string) {
  const owner: Owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8"));
  if (action === "list") return manage(owner, { action });
  if (action === "invite" && arg) {
    if (!owner.seed) throw Error("Only enrolled collections have a pairing seed.");
    const invite: Invite = { version: 2, url: owner.url, token: credential(), ...owner.seed };
    if (snapshot !== undefined) {
      if (!objectId.test(snapshot)) throw Error("Expected a snapshot manifest digest.");
      invite.base = owner.seed.manifest;
      invite.manifest = snapshot;
    }
    // Keep the private file even on a network failure. The relay may
    // already have accepted the grant before the connection dropped.
    await writeFile(arg, JSON.stringify(invite), { mode: 0o600, flag: "wx" });
    const hash = verifier(invite.token);
    console.log("Invitation", hash.slice(0, 16), "is usable once it appears as waiting.");
    return manage(owner, { action, token: invite.token });
  }
  if (action === "revoke-others")
    return manage(owner, { action: "revokeOthers", id: arg ?? owner.device });
  if ((action === "revoke" || action === "resume") && arg)
    return manage(owner, { action, id: arg });
  throw Error(
    "Expected list, invite NEW_FILE [SNAPSHOT_DIGEST], revoke ID, revoke-others [KEEP_ID] or resume ID.",
  );
}

if (import.meta.main) {
  const [, , root, action, arg, snapshot] = process.argv;
  if (!root || !action) throw Error("Usage: node apps/sync/devices.ts PAIR_DIRECTORY COMMAND");
  if (action === "generation") {
    // Only the public key goes in host configuration. Never upload the
    // owner file, which contains the separate private signing seed.
    const owner: Owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8"));
    if (!owner.signingSeed)
      throw Error("This enrollment predates signed membership. Rotate keys first.");
    console.log(generation(owner.signingSeed));
  } else if (action === "ids") {
    // Confirm the owner and the original desktop before granting access.
    // This works even when the relay is offline or all grants are paused.
    const owner: Owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8"));
    console.log("Device management", verifier(owner.token).slice(0, 16));
    console.log("Desktop", owner.device);
    if (arg) {
      const invite: Invite = JSON.parse(await readFile(arg, "utf8"));
      console.log("Invitation", verifier(invite.token).slice(0, 16));
    }
  } else {
    const sessions = await devices(root, action, arg, snapshot);
    console.table(
      sessions.map(({ created, lastSeen, ...session }) => ({
        ...session,
        created: new Date(created * 1000).toISOString(),
        // Restore clears the activity timestamp until the owner confirms
        // a device. Zero would otherwise appear as a visit in January 1970.
        lastSeen:
          !lastSeen || session.client === "invitation"
            ? null
            : new Date(lastSeen * 1000).toISOString(),
      })),
    );
  }
}
