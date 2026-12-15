// This command runs only on the trusted enrollment desktop. It neither
// contacts the relay nor deletes files. Give the host the resulting proof
// only after testing a join and keeping an independent recovery backup.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Owner } from "./pairing/grants.ts";
import { authorizeExpiration } from "./pairing/membership.ts";

export async function approveExpiration(root: string, receipt: string, destination: string) {
  const owner: Owner = JSON.parse(await readFile(join(root, "owner.json"), "utf8"));
  if (!owner.signingSeed || !owner.seed) throw Error("Expiration requires a signed enrollment.");
  const proof = authorizeExpiration(
    owner.signingSeed,
    await readFile(receipt, "utf8"),
    owner.seed.manifest,
  );
  await writeFile(destination, proof, { mode: 0o600, flag: "wx", flush: true });
}

if (import.meta.main) {
  const [, , root, receipt, destination] = process.argv;
  if (!root || !receipt || !destination || process.argv.length !== 5)
    throw Error(
      "Usage: node apps/sync/authorize-expiration.ts PAIR_DIRECTORY RECEIPT NEW_EXPIRATION_PROOF",
    );
  await approveExpiration(root, receipt, destination);
  console.log(
    "Signed permission to expire collection packets. Keep the receipt and original backup.",
  );
}
