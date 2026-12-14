// Signing in to the relay and decrypting a card are separate abilities.
// An owner credential manages access. A device credential authorizes
// transfers. The collection key opens the encrypted changes. Keeping the
// operator's files away from the relay is what lets someone else host the
// relay without needing the keys to read the cards.

import { randomBytes } from "node:crypto";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { digest, endpoint, type Invite } from "./format.ts";

export const credential = () => randomBytes(32).toString("hex");
export const verifier = (token: string) => digest(Buffer.from(token));
export type Owner = {
  url: string;
  token: string;
  device: string;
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
  | { action: "invite"; verifier: string }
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
  const owner: Owner = {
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
  const grant = db.prepare("INSERT INTO bootstrap VALUES(?,?,?)");
  grant.run(verifier(owner.token), "owner", "owner");
  grant.run(verifier(desktop), "device", "desktop");
  if (phone) grant.run(verifier(phone), "device", "ios");
  if (invite) grant.run(verifier(invite.token), "invite", "invitation");
  db.exec("COMMIT");
  return owner;
}

export async function manage(owner: Owner, command: Command): Promise<Session[]> {
  const response = await fetch(new URL("/v1/sessions", endpoint(owner.url)), {
    method: "POST",
    headers: { Authorization: "Bearer " + owner.token, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok)
    throw Error(
      "Session management failed (" + response.status + "). Check the owner file and device ID.",
    );
  return response.json() as Promise<Session[]>;
}
