import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type TestContext } from "node:test";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { joinReplica } from "../join.ts";
import { credential, manage } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import { fixture } from "./fixture.ts";

export const photo = Buffer.alloc(2 * 1024 * 1024 + 57, 71);
export const audio = Buffer.alloc(24689, 80);

export async function seeded(t: TestContext) {
  const { mac, relay, config, startRelay, cleanup, owner } = fixture(t);
  const server = await startRelay();
  owner.url = config.url = server.url;
  const host = join(mac, "collection.media");
  writeFileSync(join(host, "background.bin"), photo);
  writeFileSync(join(host, "turn.mp3"), audio);
  writeFileSync(join(host, "empty.txt"), "");
  const invite = await publishSeed(mac, relay, { ...config, token: credential() });
  await manage(owner, { action: "invite", token: invite.token });
  const objects = join(relay, "objects");
  const sound = join(
    objects,
    readdirSync(objects).find((id) => statSync(join(objects, id)).size === audio.length + 28)!,
  );
  const target = join(relay, "..", "receiver");
  const directory = join(target, "collection.media");
  const path = (name: string) => join(directory, name);
  const installed = () => JSON.parse(readFileSync(join(target, "orbit-sync.json"), "utf8"));
  function open(source = false) {
    const publisher = { ...config, seedKey: Buffer.from(invite.secret, "base64").toString("hex") };
    const media = openOrbitMedia(source ? host : directory, source ? publisher : installed());
    cleanup.push(() => media.close());
    return media;
  }
  async function pair() {
    assert.equal(await joinReplica(invite, target), 2);
    assert.deepEqual(readdirSync(directory), ["empty.txt"]);
    assert(!readFileSync(join(target, "orbit-media", "seed.json")).includes(installed().seedKey));
  }
  return {
    owner,
    host,
    config,
    open,
    pair,
    target,
    path,
    installed,
    sound,
    objects,
    server,
    startRelay,
    cleanup,
  };
}
