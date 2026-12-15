// A second, isolated enrollment lets the simulator exercise the operator
// cutover without sharing owner credentials with the test app. The phone
// sends a grade before requesting the second invitation. The Mac must
// apply that grade before it can produce the new encrypted snapshot.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { rotate } from "../rotate.ts";
import { setServicePaused } from "../service.ts";
import { fixture, startRelay } from "./fixture.ts";

export async function iosRotation(t: TestContext) {
  const { mac, relay, owner, config, cleanup, startRelay: serve, connect } = fixture(t);
  const root = dirname(relay);
  config.url = owner.url = (await serve()).url;
  const first = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", verifier: verifier(first.token) });
  owner.seed = { manifest: first.manifest, secret: first.secret };
  writeFileSync(join(root, "owner.json"), JSON.stringify(owner));
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  const media = openOrbitMedia(join(mac, "collection.media"), config);
  await media.step(false);
  await media.close();
  let host: string | undefined;
  return {
    first,
    async switchKeys() {
      const desktop = connect(mac);
      const progress = await desktop.step(false, AbortSignal.timeout(5000));
      assert.equal(progress.cursor, 1);
      assert.deepEqual(desktop.db.query("SELECT ease FROM revlog"), [[4]]);
      desktop.db.close();
      const attachments = openOrbitMedia(join(mac, "collection.media"), config);
      try {
        assert.equal((await attachments.step(false)).cursor, 1);
        assert.equal(
          readFileSync(join(mac, "collection.media", "from-phone.txt"), "utf8"),
          "answer",
        );
      } finally {
        await attachments.close();
      }
      await setServicePaused(owner, true, 0);
      const next = await rotate(
        root,
        join(root, "..", "rotated"),
        "https://next.example.org/v1/changes",
      );
      host = (await startRelay(cleanup, next.relay)).url;
      return { ...JSON.parse(readFileSync(next.invitation, "utf8")), url: host };
    },
    verify() {
      assert(host, "Simulator never requested the rotated enrollment");
    },
  };
}
