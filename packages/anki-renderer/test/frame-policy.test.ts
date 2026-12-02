import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { startCardFrameServer } from "../src/node/frame-server.ts";

test("card connection approvals do not grant script or media access", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "orbit-frame-policy-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const connectionOrigins of [[], ["https://api.example.com"]]) {
    const server = await startCardFrameServer({
      mediaDirectory: directory,
      ankiAssetsDirectory: directory,
      parentOrigin: "http://127.0.0.1:3000",
      connectionOrigins,
    });
    try {
      const response = await fetch(server.frameUrl);
      assert.equal(response.status, 200);
      const policy = response.headers.get("content-security-policy")!;
      const directives = Object.fromEntries(
        policy.split("; ").map((directive) => {
          const [name, ...values] = directive.split(" ");
          return [name, values];
        }),
      );
      assert.deepEqual(directives["connect-src"], [server.origin, ...connectionOrigins]);
      for (const name of ["script-src", "img-src", "media-src", "font-src"])
        assert.ok(!directives[name].includes("https://api.example.com"), name);
      assert.ok(!policy.split(/\s+/).includes("https:"));
      assert.deepEqual(directives["form-action"], ["'none'"]);
    } finally {
      await server.close();
    }
  }
});
