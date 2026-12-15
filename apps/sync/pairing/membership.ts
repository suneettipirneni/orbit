// Each enrollment has a distinct Ed25519 signing key. Only the owner
// stores its seed. The public key doubles as the generation identifier.
//
//   owner -> signed desktop or initial device
//         -> signed invitation -> one device chosen during claim
//
// The invitation token already contains 32 independent random bytes.
// Use it as the seed of a one-use delegation key. The relay can sign
// the claimed device while handling the invitation, but a database
// containing only its verifier cannot derive that key on its own.
import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { digest, objectId } from "./format.ts";

function key(seed: string) {
  if (!objectId.test(seed)) throw Error("Invalid membership signing key.");
  // RFC 8410 PKCS#8 wrapper for the raw 32-byte Ed25519 seed. Node
  // imports this envelope, while ring accepts the same seed directly.
  return createPrivateKey({
    key: Buffer.from("302e020100300506032b657004220420" + seed, "hex"),
    format: "der",
    type: "pkcs8",
  });
}

export function generation(seed: string) {
  const { x } = createPublicKey(key(seed)).export({ format: "jwk" });
  if (!x) throw Error("Missing Ed25519 public key.");
  return Buffer.from(x, "base64url").toString("hex");
}

export function certificate(seed: string, role: "owner" | "device" | "invite", token: string) {
  const verifier = digest(Buffer.from(token));
  const delegate = role === "invite" ? generation(token) : "";
  // All fields after the fixed domain are closed role names, lowercase
  // hex or empty. The final empty field indicates a direct owner grant.
  const message = ["Orbit/membership/v1", generation(seed), role, verifier, delegate, ""].join(
    "\n",
  );
  return {
    verifier,
    delegate,
    signature: sign(null, Buffer.from(message), key(seed)).toString("hex"),
  };
}

// The relay cannot decrypt the snapshot. Sign the exact checkpoint that
// was replayed and the IDs it must retain, including the original seed
// and its media. Never put the owner secret or a filename in this proof.
// The host checks the signature over all lines following the first one.
export function signRetention(
  seed: string,
  position: { cursor: number; checkpoint: string },
  manifest: string,
  objects: string[],
) {
  const body = [
    "Orbit/retention/v1",
    position.cursor,
    position.checkpoint,
    manifest,
    ...objects,
  ].join("\n");
  return sign(null, Buffer.from(body), key(seed)).toString("hex") + "\n" + body;
}
