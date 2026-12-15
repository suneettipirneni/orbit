import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { createServer } from "node:http";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { manage, verifier } from "../pairing/grants.ts";
import { startRelay } from "./fixture.ts";
import { audio, seeded } from "./initial-media-fixture.ts";

// Exercise the SDK's real S3 transport on loopback. The test endpoint sees
// only signed requests for digest keys. No cloud account or real data.
test(
  "a private bucket serves encrypted pairing and inline media with revocation in flight",
  { timeout: 25000 },
  async (t) => {
    const { server, cleanup, objects, sound, pair, open, path, installed, owner } = await seeded(t);
    await server.close();
    const relay = dirname(objects);
    const bucket = new Map<string, Buffer>();
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let hold = false;
    const endpoint = createServer(async (req, res) => {
      assert.match(req.headers.authorization ?? "", /^AWS4-HMAC-SHA256 Credential=fixture\//);
      const key = req.url!;
      assert.match(key, /^\/private\/orbit\/[a-f0-9]{64}$/);
      if (req.method === "PUT") {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        bucket.set(key, Buffer.concat(chunks));
        res.writeHead(200, { ETag: '"test"' }).end();
        return;
      }
      assert.equal(req.method, "GET");
      if (hold) {
        started.resolve();
        await release.promise;
      }
      const bytes = bucket.get(key)!;
      res
        .writeHead(200, {
          "Content-Length": bytes.length,
          "Last-Modified": new Date().toUTCString(),
          ETag: '"test"',
        })
        .end(bytes);
    });
    endpoint.listen(0, "127.0.0.1");
    await once(endpoint, "listening");
    t.after(() => {
      release.resolve();
      endpoint.close();
      endpoint.closeAllConnections();
    });
    const address = endpoint.address();
    assert(address && typeof address !== "string");
    const blobs = {
      ORBIT_BLOB_URL: "s3://private/orbit",
      AWS_ENDPOINT: "http://127.0.0.1:" + address.port,
      AWS_ENDPOINT_URL_S3: "http://127.0.0.1:" + address.port,
      AWS_REGION: "us-east-1",
      AWS_ALLOW_HTTP: "true",
      AWS_ACCESS_KEY_ID: "fixture",
      AWS_SECRET_ACCESS_KEY: "local-only",
    };
    const binary =
      process.env.ORBIT_SYNC_BINARY ??
      fileURLToPath(new URL("../target/debug/orbit-sync", import.meta.url));
    await promisify(execFile)(binary, ["--publish-blobs", relay], { env: blobs });
    assert.equal(bucket.size, readdirSync(objects).length);
    for (const id of readdirSync(objects))
      assert.deepEqual(bucket.get("/private/orbit/" + id), readFileSync(join(objects, id)));
    renameSync(objects, objects + ".offline");
    await startRelay(cleanup, relay, Number(new URL(server.url).port), { blobs });
    await pair();
    const receiver = open();
    receiver.prioritize(["[sound:turn.mp3]"]);
    assert.deepEqual((await receiver.step(false)).keys, ["media", "media:turn.mp3"]);
    assert.deepEqual(readFileSync(path("turn.mp3")), audio);

    // Revocation must finish while the bucket is still holding the GET.
    hold = true;
    const token = installed().token;
    const request = fetch(new URL("/v1/objects/" + basename(sound), server.url), {
      headers: { Authorization: "Bearer " + token },
    });
    await started.promise;
    await manage(owner, { action: "revoke", id: verifier(token).slice(0, 16) });
    release.resolve();
    assert.equal((await request).status, 401);
  },
);
