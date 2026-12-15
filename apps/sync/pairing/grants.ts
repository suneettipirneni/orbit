// Signing in to the relay and decrypting a card are separate abilities.
// An owner credential manages access. A device credential authorizes
// transfers. The collection key opens the encrypted changes. Keeping the
// operator's files away from the relay is what lets someone else host the
// relay without needing the keys to read the cards.

import { randomBytes } from "node:crypto";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { certificate, generation } from "./membership.ts";
import { ownerRequest } from "./owner-request.ts";
import { digest, endpoint, type Invite } from "./format.ts";

export const credential = () => randomBytes(32).toString("hex");
export const verifier = (token: string) => digest(Buffer.from(token));
export type Owner = {
  url: string;
  token: string;
  device: string;
  signingSeed?: string;
  seed?: Pick<Invite, "manifest" | "secret">;
};
type Session = {
  id: string;
  client: string;
  created: number;
  lastSeen: number;
  status: string;
  invitation: string | null;
};
type Command =
  | { action: "list" }
  | { action: "invite"; token: string }
  | { action: "revoke" | "resume" | "revokeOthers"; id: string };

// Only relay/ goes to the host. The operator keeps the credential for
// managing grants and the private seed for future invitations separately.
export function provision(
  root: string,
  url: string,
  desktop: string,
  phone?: string,
  invite?: Invite,
) {
  const signingSeed = credential();
  const owner: Owner = {
    signingSeed,
    url: endpoint(url).href,
    token: credential(),
    device: verifier(desktop).slice(0, 16),
  };
  if (invite) owner.seed = { manifest: invite.manifest, secret: invite.secret };
  writeFileSync(join(root, "owner.json"), JSON.stringify(owner), { mode: 0o600, flag: "wx" });
  const path = join(root, "relay", "access.sqlite");
  closeSync(openSync(path, "wx", 0o600));
  using db = new DatabaseSync(path);
  db.exec(
    "BEGIN; CREATE TABLE bootstrap(verifier TEXT PRIMARY KEY,role TEXT NOT NULL,client TEXT NOT NULL)",
  );
  db.exec(`PRAGMA user_version=1;
   CREATE TABLE membership_root(singleton INTEGER PRIMARY KEY CHECK(singleton=1), generation TEXT NOT NULL) STRICT;
   CREATE TABLE certificates(verifier TEXT PRIMARY KEY,delegate TEXT NOT NULL,signature TEXT NOT NULL,issuer TEXT NOT NULL) STRICT;`);
  db.prepare("INSERT INTO membership_root VALUES(1,?)").run(generation(signingSeed));
  function grant(token: string, role: "owner" | "device" | "invite", client: string) {
    const proof = certificate(signingSeed, role, token);
    db.prepare("INSERT INTO bootstrap VALUES(?,?,?)").run(proof.verifier, role, client);
    db.prepare("INSERT INTO certificates VALUES(?,?,?,'')").run(
      proof.verifier,
      proof.delegate,
      proof.signature,
    );
  }
  grant(owner.token, "owner", "owner");
  grant(desktop, "device", "desktop");
  if (phone) grant(phone, "device", "ios");
  if (invite) grant(invite.token, "invite", "invitation");
  db.exec("COMMIT");
  return owner;
}

export async function manage(owner: Owner, command: Command): Promise<Session[]> {
  // Never send the invitation secret in an owner command. Older
  // enrollments accept only the verifier until the next rotation.
  const body =
    command.action === "invite"
      ? {
          action: "invite",
          ...(owner.signingSeed
            ? certificate(owner.signingSeed, "invite", command.token)
            : { verifier: verifier(command.token) }),
        }
      : command;
  const response = await ownerRequest(owner, "/v1/sessions", body);
  if (!response.ok)
    throw Error(
      "Session management failed (" + response.status + "). Check the owner file and device ID.",
    );
  return response.json() as Promise<Session[]>;
}

// A staged enrollment has exactly three grants. Recompute them before
// cutover so a mismatched owner file or damaged registry cannot strand
// a user after their first successful local open.
export function verifyBootstrap(root: string, owner: Owner, desktop: string, invite: Invite) {
  const seed = owner.signingSeed;
  if (
    !seed ||
    owner.url !== invite.url ||
    owner.device !== verifier(desktop).slice(0, 16) ||
    owner.seed?.manifest !== invite.manifest ||
    owner.seed.secret !== invite.secret
  )
    throw Error("The staged owner does not match the invitation.");
  using db = new DatabaseSync(join(root, "relay", "access.sqlite"), {
    readOnly: true,
    allowExtension: false,
  });
  db.exec("PRAGMA trusted_schema=OFF");
  if (
    db.prepare("SELECT generation FROM membership_root WHERE singleton=1").get()?.generation !==
      generation(seed) ||
    db.prepare("SELECT count(*) AS n FROM bootstrap").get()?.n !== 3
  )
    throw Error("Invalid staged device registry.");
  const query = db.prepare(`SELECT 1 FROM bootstrap JOIN certificates USING(verifier)
    WHERE verifier=? AND role=? AND delegate=? AND signature=? AND issuer=''`);
  for (const [token, role] of [
    [owner.token, "owner"],
    [desktop, "device"],
    [invite.token, "invite"],
  ] as const) {
    const proof = certificate(seed, role, token);
    if (!query.get(proof.verifier, role, proof.delegate, proof.signature))
      throw Error("Missing staged device grant.");
  }
}
