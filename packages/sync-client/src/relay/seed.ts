// A new device may still be filling gaps from the pairing snapshot while
// another device changes the same file. The adapter drains ordered media
// changes first. A seed object is only a candidate for a remaining gap.
//
//   journal digest -> inline response or object GET -> bounded bytes
//                                                     |
//                                       owner verifies and checkpoints
//
// HTTP length checks detect truncation. They cannot establish identity
// or authorize a file write. Both download paths go through seedChunk.

import { checkRelayAccess } from "./response.ts";
import type { RelayFetch } from "./types.ts";

// The private journal supplies a digest from the verified seed manifest.
// A relay response may never choose a download URL or a destination file.
export async function fetchSeedObject(
  send: RelayFetch,
  endpoint: URL,
  token: string | undefined,
  id: string,
  signal: AbortSignal,
  inline?: Response,
) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid initial attachment identifier.");
  const response =
    inline ??
    (await send(new URL("objects/" + id, endpoint).href, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: token ? { Authorization: "Bearer " + token } : {},
    }));
  checkRelayAccess(response);
  const length = Number(response.headers.get("content-length"));
  if (!response.ok || !Number.isInteger(length) || length < 29 || length > 8 * 1024 * 1024)
    throw Error("Initial attachment download failed.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== length) throw Error("Incomplete initial attachment.");
  return bytes;
}
