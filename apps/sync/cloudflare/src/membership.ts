// Mirrors pairing/membership.ts. A verifier alone must not be enough
// to invent a device grant in a restored registry.
//
//   owner signature -> invitation's public key -> one device verifier
//   owner signature ---------------------------> initial desktop
//
// Only the claim request carries the invitation seed. The Durable Object
// stores the public proof and can validate it again on the next request.
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { digest, requireThat } from "./common";

export type Role = "owner" | "invite" | "device";
export type Grant = {
  verifier: string;
  client: string;
  role: Role;
  signature: string;
  delegate: string;
  issuer?: string;
};

function message(root: string, g: Omit<Grant, "signature">) {
  return Buffer.from(
    ["Orbit/membership/v1", root, g.role, g.verifier, g.delegate, g.issuer ?? ""].join("\n"),
  );
}

export function verifyGrant(root: string, g: Grant, authority = root) {
  requireThat(["owner", "invite", "device"].includes(g.role) && digest.test(g.verifier), 401);
  requireThat(g.role === "invite" ? digest.test(g.delegate) : g.delegate === "", 401);
  requireThat(digest.test(authority) && /^[a-f0-9]{128}$/.test(g.signature), 401);
  const key = createPublicKey({
    key: Buffer.from("302a300506032b6570032100" + authority, "hex"),
    type: "spki",
    format: "der",
  });
  requireThat(verify(null, message(root, g), key, Buffer.from(g.signature, "hex")), 401);
}

export function delegate(
  root: string,
  token: string,
  issuer: string,
  client: string,
  verifier: string,
): Grant {
  const grant = { role: "device" as const, verifier, client, issuer, delegate: "" };
  const key = createPrivateKey({
    key: Buffer.from("302e020100300506032b657004220420" + token, "hex"),
    type: "pkcs8",
    format: "der",
  });
  return { ...grant, signature: sign(null, message(root, grant), key).toString("hex") };
}
