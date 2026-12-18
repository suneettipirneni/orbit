import { body, digest, hash, requireThat } from "./common";
import { verifyGrant, type Grant } from "./membership";
import type { Account } from "../../accounts/approvals.ts";

// The client chooses a fresh nonce for each snapshot. The server namespaces
// it by the authenticated user. Retrying a lost response yields the same ID,
// while another account using the same nonce writes an unrelated prefix.
//
//   local snapshot -> PUT sealed chunks -> POST public certificates
//                                              |
//                                  publish enrollment once in R2
//                                              |
//                                  link account + approve this device
//
// The directory never accepts an owner ID, storage path or raw key from
// the client. The only public R2 read path still requires a device grant.
export async function provision(
  request: Request,
  account: Account,
  storage: DurableObjectStorage,
  bucket: R2Bucket,
) {
  const url = new URL(request.url);
  const route = /^\/api\/provision\/([a-f0-9]{64})(?:\/([a-f0-9]{64}))?$/.exec(url.pathname);
  requireThat(route, 404);
  const [, nonce, object] = route;
  const id = hash(JSON.stringify(["orbit/collection/v1", account.userId, nonce]));
  const prefix = url.hostname + "/c/" + id;
  const sql = storage.sql;
  const existing = () =>
    sql.exec("SELECT userId FROM orbit_collection WHERE id=?", id).toArray()[0];
  if (request.method === "GET" && !object) return Response.json({ id, created: !!existing() });
  if (request.method === "PUT" && object) {
    requireThat(!existing(), 409);
    const length = Number(request.headers.get("content-length"));
    requireThat(request.body && length >= 28 && length <= 8 * 1024 * 1024, 413);
    const bytes = await request.arrayBuffer();
    requireThat(bytes.byteLength === length && hash(new Uint8Array(bytes)) === object);
    await bucket.put(prefix + "/seed/" + object, bytes, { sha256: object });
    return new Response(null, { status: 204 });
  }
  requireThat(request.method === "POST" && !object, 405);
  const { generation, grants, manifest } = JSON.parse(await body(request, 8192));
  requireThat(
    typeof generation === "string" &&
      digest.test(generation) &&
      typeof manifest === "string" &&
      digest.test(manifest),
  );
  requireThat(Array.isArray(grants) && grants.length === 3);
  const roles = { owner: "owner", device: "desktop", invite: "invitation" };
  const certificates = grants.map(({ role, client, verifier, signature, delegate }: Grant) => {
    const proof = { role, client, verifier, signature, delegate };
    requireThat(
      (client === roles[role] || (role === "device" && client === "ios")) &&
        typeof verifier === "string" &&
        typeof signature === "string" &&
        typeof delegate === "string",
    );
    verifyGrant(generation, proof);
    return proof;
  });
  requireThat(
    new Set(certificates.map((g) => g.role)).size === 3 &&
      new Set(certificates.map((g) => g.verifier.slice(0, 16))).size === 3,
  );
  requireThat(await bucket.head(prefix + "/seed/" + manifest), 409);
  const name = "My collection";
  const record = JSON.stringify({
    generation,
    grants: certificates,
    userId: account.userId,
    name,
    manifest,
  });
  const key = prefix + "/enrollment.json";
  // A lost response must never replace an existing owner or restore grants.
  if (!(await bucket.put(key, record, { onlyIf: { etagDoesNotMatch: "*" } })))
    requireThat((await (await bucket.get(key))?.text()) === record, 409);
  storage.transactionSync(() => {
    const saved = existing();
    if (saved) {
      requireThat(saved.userId === account.userId, 403);
      return;
    }
    requireThat(
      sql
        .exec(
          "SELECT 1 FROM session WHERE id=? AND userId=? AND julianday(expiresAt)>julianday('now')",
          account.sessionId,
          account.userId,
        )
        .toArray().length,
      401,
    );
    sql.exec(
      "INSERT INTO orbit_collection(id,userId,registry,name) VALUES(?,?,?,?)",
      id,
      account.userId,
      id,
      name,
    );
    // The user explicitly opted in to syncing this device. Additional devices
    // and owner management still require a separate approval.
    const device = certificates.find((g) => g.role === "device")!;
    sql.exec(
      "INSERT INTO orbit_approval(collection,grantHash,sessionId) VALUES(?,?,?)",
      id,
      device.verifier,
      account.sessionId,
    );
  });
  return Response.json({ id });
}
