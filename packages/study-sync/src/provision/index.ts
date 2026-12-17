import { send, type Login } from "./account.ts";
export { request, beginLogin, pollLogin, type Login, type Challenge } from "./account.ts";
export { showPairing, type PairingMaterial } from "./approval.ts";
const digest = /^[a-f0-9]{64}$/;
export type Snapshot = { ids: string[]; generation: string; grants: unknown[]; manifest: string };
export async function reserve(login: Login, nonce: string) {
  if (!digest.test(nonce)) throw Error("Invalid enrollment.");
  const path = "provision/" + nonce;
  async function upload(method: string, body?: string | Uint8Array, id?: string) {
    const response = await send(
      login.origin,
      path + (id ? "/" + id : ""),
      method,
      body,
      login.token,
    );
    if (!response.ok)
      throw Error("Couldn’t save this collection. Check your connection and beta access.");
    return response;
  }
  const { id, created } = await (await upload("GET")).json();
  if (typeof id !== "string" || !digest.test(id)) throw Error("Invalid collection ID.");
  return {
    id,
    created: created === true,
    url: login.origin + "/c/" + id + "/v1/changes",
    // Read one sealed chunk at a time. The adapter keeps plaintext and all
    // private credentials outside this interface, even for a large library.
    async transfer(
      { ids }: Snapshot,
      read: (id: string) => Promise<Uint8Array>,
      progress: (done: number, total: number) => void,
    ) {
      let done = 0;
      for (const key of ids) {
        if (!digest.test(key)) throw Error("Unexpected snapshot file.");
        await upload("PUT", await read(key), key);
        progress(++done, ids.length);
      }
    },
    async publish({ generation, grants, manifest }: Snapshot) {
      // A lost response can mean success. Retrying these identical bytes
      // is safe because the server binds this nonce to one account.
      const body = JSON.stringify({ generation, grants, manifest });
      const commit = async () => {
        if ((await (await upload("POST", body)).json()).id !== id)
          throw Error("Unexpected collection ID.");
      };
      await commit().catch(commit);
    },
  };
}
