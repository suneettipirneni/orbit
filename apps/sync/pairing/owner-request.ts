// One way to send the owner credential. A redirect must never forward
// it to a second host. The owner file may also contain a seed decryption
// secret. Only transmit the explicit command, never the whole file.

import { endpoint } from "./format.ts";
import type { Owner } from "./grants.ts";

export function ownerRequest(
  owner: Owner,
  path: "/v1/sessions" | "/v1/service" | "/v1/service?history=1",
  command?: object,
) {
  return fetch(new URL(path.slice("/v1/".length), endpoint(owner.url)), {
    method: command ? "POST" : "GET",
    headers: { Authorization: "Bearer " + owner.token, "Content-Type": "application/json" },
    body: command ? JSON.stringify(command) : undefined,
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
}
