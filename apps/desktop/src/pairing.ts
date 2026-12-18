import { randomBytes, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { certificate } from "../../sync/pairing/membership.ts";
import { showPairing, type Login } from "../../../packages/study-sync/src/provision/index.ts";
import type { SyncAccount } from "@orbit/contracts";

// Keep both the owner's signing key and the account bearer in the main
// process. The workspace receives only the single-use invitation it draws.
export async function desktopCode(folder: string, login: Login, account: SyncAccount) {
  const owner = JSON.parse(await readFile(join(folder, "owner.json"), "utf8"));
  const invite = JSON.parse(await readFile(join(folder, "join.orbit"), "utf8"));
  if (invite.url !== owner.url) throw Error("Mismatched invitation.");
  function material(token: string) {
    const proof = certificate(owner.signingSeed, "invite", token);
    return {
      invite: { ...invite, token },
      proof,
      verifier: proof.verifier,
      ownerToken: owner.token,
      ownerId: createHash("sha256").update(owner.token).digest("hex").slice(0, 16),
    };
  }
  return showPairing(login, account, material(invite.token), async () =>
    material(randomBytes(32).toString("hex")),
  );
}
