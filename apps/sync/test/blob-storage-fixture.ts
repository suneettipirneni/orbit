import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startRelay } from "./fixture.ts";
import { seeded } from "./initial-media-fixture.ts";

// The SDK sends real provider requests to a disposable loopback server.
// The Google emulator omits OAuth. No test requires cloud credentials.
function providers(endpoint: string): Record<"s3" | "gs" | "az", Record<string, string>> {
  return {
    s3: {
      ORBIT_BLOB_URL: "s3://private/orbit",
      AWS_ENDPOINT_URL_S3: endpoint,
      AWS_REGION: "us-east-1",
      AWS_ALLOW_HTTP: "true",
      AWS_ACCESS_KEY_ID: "fixture",
      AWS_SECRET_ACCESS_KEY: "local-only",
    },
    gs: {
      ORBIT_BLOB_URL: "gs://private/orbit",
      GOOGLE_BASE_URL: endpoint,
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({
        private_key: "unused",
        private_key_id: "unused",
        client_email: "fixture@example.invalid",
        disable_oauth: true,
      }),
    },
    az: {
      ORBIT_BLOB_URL: "az://private/orbit",
      AZURE_STORAGE_ENDPOINT: endpoint,
      AZURE_STORAGE_ACCOUNT_NAME: "fixture",
      AZURE_STORAGE_ACCOUNT_KEY: Buffer.alloc(32, 7).toString("base64"),
      AZURE_ALLOW_HTTP: "true",
    },
  };
}

export async function published(
  t: TestContext,
  beforeRead: (key: string) => Promise<number>,
  provider: keyof ReturnType<typeof providers> = "s3",
) {
  const seed = await seeded(t);
  const { server, cleanup, objects, pair } = seed;
  await server.close();
  const relay = dirname(objects);
  const bucket = new Map<string, Buffer>();
  const endpoint = createServer(async (req, res) => {
    if (provider === "s3")
      assert.match(req.headers.authorization ?? "", /^AWS4-HMAC-SHA256 Credential=fixture\//);
    if (provider === "az") assert.match(req.headers.authorization ?? "", /^SharedKey fixture:/);
    // Google's XML API escapes the slash between prefix and digest.
    const key = decodeURIComponent(req.url!);
    assert.match(key, /^\/private\/orbit\/[a-f0-9]{64}$/);
    if (req.method === "PUT") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      bucket.set(key, Buffer.concat(chunks));
      res
        .writeHead(provider === "az" ? 201 : 200, { "x-goog-generation": "1", ETag: '"test"' })
        .end();
      return;
    }
    assert.equal(req.method, "GET");
    const status = await beforeRead(key);
    if (status !== 200) {
      res.writeHead(status).end();
      return;
    }
    const bytes = bucket.get(key);
    if (!bytes) {
      res.writeHead(404).end();
      return;
    }
    res
      .writeHead(200, {
        "x-goog-generation": "1",
        "Content-Length": bytes.length,
        "Last-Modified": new Date().toUTCString(),
        ETag: '"test"',
      })
      .end(bytes);
  });
  endpoint.listen(0, "127.0.0.1");
  await once(endpoint, "listening");
  t.after(() => {
    endpoint.close();
    endpoint.closeAllConnections();
  });
  const address = endpoint.address();
  assert(address && typeof address !== "string");
  const blobs = providers("http://127.0.0.1:" + address.port)[provider];
  const binary =
    process.env.ORBIT_SYNC_BINARY ??
    fileURLToPath(new URL("../target/debug/orbit-sync", import.meta.url));
  await promisify(execFile)(binary, ["--publish-blobs", relay], {
    env: { ...blobs, LLVM_PROFILE_FILE: process.env.LLVM_PROFILE_FILE },
  });
  assert.equal(bucket.size, readdirSync(objects).length);
  for (const id of readdirSync(objects))
    assert.deepEqual(bucket.get("/private/orbit/" + id), readFileSync(join(objects, id)));
  renameSync(objects, objects + ".offline");
  const live = await startRelay(cleanup, relay, Number(new URL(server.url).port), { blobs });
  await pair();
  const run = (...args: string[]) =>
    promisify(execFile)(binary, args, {
      env: { ...blobs, LLVM_PROFILE_FILE: process.env.LLVM_PROFILE_FILE },
    });
  return { ...seed, server: live, relay, bucket, run, blobs };
}
