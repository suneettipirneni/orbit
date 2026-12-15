import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { credential } from "../pairing/grants.ts";
import { publishSeed } from "../pairing/publish.ts";
import type { fixture } from "./fixture.ts";

// Pin the fixture's ephemeral port before publishing the original seed.
// Capture this before any study action so a snapshot must replay the
// relay's decisions to reconstruct the later schedule.
export async function publishOriginal({ owner, config, relay, mac }: ReturnType<typeof fixture>) {
  const root = dirname(relay);
  owner.url = config.url;
  const { manifest, secret } = await publishSeed(mac, relay, { ...config, token: credential() });
  owner.seed = { manifest, secret };
  writeFileSync(join(root, "owner.json"), JSON.stringify(owner));
  writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
  return { root, objects: join(root, "derived"), target: join(root, "third") };
}
