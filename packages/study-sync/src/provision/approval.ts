import { request, type Login } from "./account.ts";
import type { SyncAccount } from "@orbit/contracts";
import { pairingCode, type Invitation } from "./pairing.ts";

// A scanned invitation can be claimed once. Prefer the original grant
// until claimed or expired. For a subsequent device the owner signs a
// fresh grant locally. Only its public proof goes to /sessions.
export type PairingMaterial = {
  invite: Invitation;
  verifier: string;
  ownerId: string;
  ownerToken: string;
  proof: { verifier: string; delegate: string; signature: string };
};
export async function showPairing(
  login: Login,
  account: SyncAccount,
  initial: PairingMaterial,
  renew: () => Promise<PairingMaterial>,
) {
  const relay = new URL(initial.invite.url);
  const id = relay.pathname.split("/")[2];
  const collection = account.collections.find((c) => c.id === id);
  if (relay.origin !== login.origin || !collection || collection.unavailable)
    throw Error("Sign in to the account that owns this collection.");
  async function approve(device: string) {
    const response = await request(
      login.origin,
      "access",
      { collection: id, device, enable: true },
      login.token,
    );
    if (!response.ok) throw Error("Couldn’t approve pairing. Check your account.");
  }
  let material = initial;
  if (
    !collection.devices.some(
      (d) =>
        d.id === initial.verifier.slice(0, 16) &&
        d.client === "invitation" &&
        d.status === "available" &&
        !d.paused,
    )
  ) {
    const owner = collection.devices.find((d) => d.id === initial.ownerId && d.client === "owner");
    if (!owner || owner.paused)
      throw Error("Enable owner access in your account to create a new code.");
    material = await renew();
    if (!owner.approved) await approve(owner.id);
    const { verifier, delegate, signature } = material.proof;
    const response = await fetch(new URL("sessions", relay).href, {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      headers: {
        authorization: "Bearer " + initial.ownerToken,
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "invite", verifier, delegate, signature }),
    });
    if (!response.ok) throw Error("Couldn’t create another invitation.");
  }
  const code = pairingCode(material.invite);
  await approve(material.verifier.slice(0, 16));
  return code;
}
