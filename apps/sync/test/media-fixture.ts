import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { openOrbitMedia } from "../../../packages/collection/src/native/orbit-media.ts";
import { fixture } from "./fixture.ts";

export async function devices(t: TestContext) {
  const { config, configFor, mac, phone, cleanup, startRelay } = fixture(t);
  config.url = (await startRelay()).url;
  function open(profile: string) {
    const directory = join(profile, "collection.media");
    mkdirSync(directory, { recursive: true });
    const media = openOrbitMedia(directory, configFor(profile));
    cleanup.push(() => media.close());
    return { ...media, path: (name: string) => join(directory, name) };
  }
  return { mac, phone, open, config };
}
