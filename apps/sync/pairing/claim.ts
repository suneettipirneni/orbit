// An invitation should work once even if a connection drops at the worst
// possible moment. The device chooses its own credential before contacting
// the relay. The relay remembers a fingerprint of that choice.
//
//   first try   save random bytes -> send proof -> server binds -> reply lost
//   retry       read same bytes   -> same proof -> same device -> success
//
// Include the destination and server when deriving the proof so another
// installation cannot accidentally inherit this device's grant.

import { createHmac, randomBytes } from "node:crypto";
import { constants, open, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { digest, endpoint, type Invite } from "./format.ts";
import { verifier } from "./grants.ts";

// Persist randomness before the first request. A crash after the server
// commits must produce the same proof, including on a new process.
export async function claim(invite: Invite, cache: string, target: string, signal?: AbortSignal) {
  if (invite.version === 1) return { invite };
  const server = endpoint(invite.url);
  const path = join(cache, "device-" + digest(Buffer.from(resolve(target))));
  await writeFile(path, randomBytes(32), { mode: 0o600, flag: "wx", flush: true }).catch(
    (e: NodeJS.ErrnoException) => {
      if (e.code !== "EEXIST") throw e;
    },
  );
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  let token: string;
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size !== 32 || (info.mode & 0o077) !== 0)
      throw Error("Invalid pending device credential.");
    // Never reuse a credential if a modified invitation points elsewhere.
    token = createHmac("sha256", await file.readFile())
      .update(JSON.stringify([server.href, invite.token, resolve(target)]))
      .digest("hex");
  } finally {
    await file.close();
  }
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(new URL("/v1/pair", server), {
    method: "POST",
    headers: { Authorization: "Bearer " + invite.token, "Content-Type": "application/json" },
    body: JSON.stringify({ client: "desktop", verifier: verifier(token) }),
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  });
  if (response.status !== 204)
    throw Error(
      "Pairing failed (" +
        response.status +
        "). Check account approval and whether the invitation is still valid.",
    );
  return { invite: { ...invite, token }, path };
}
