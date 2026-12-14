// The private journal supplies a digest from the verified seed manifest.
// A relay response may never choose a download URL or a destination file.
export async function fetchSeedObject(send, endpoint, token, id, signal, inline) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error("Invalid initial attachment identifier.");
  const response =
    inline ??
    (await send(new URL("/v1/objects/" + id, endpoint).href, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      headers: { Authorization: "Bearer " + token },
    }));
  if (response.status === 401) return null;
  const length = Number(response.headers.get("content-length"));
  if (!response.ok || !Number.isInteger(length) || length < 29 || length > 8 * 1024 * 1024)
    throw Error("Initial attachment download failed.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== length) throw Error("Incomplete initial attachment.");
  return bytes;
}
