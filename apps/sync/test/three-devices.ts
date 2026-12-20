import assert from "node:assert/strict";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { credential, manage, verifier } from "../pairing/grants.ts";
import { fixture } from "./fixture.ts";
import { studySeed } from "./backlog-fixture.ts";

const signal = () => AbortSignal.timeout(5000);

// Enroll the third copy separately, so server session scope is exercised
// even when all three profiles originate from the same closed seed.
export async function devices(t: TestContext, extraCards = 0) {
  const { config, configFor, owner, mac, phone, connect, startRelay, relay } = fixture(t);
  owner.url = config.url = (await startRelay()).url;
  if (extraCards) studySeed(mac, phone, extraCards);
  const tablet = join(relay, "..", "tablet");
  mkdirSync(tablet);
  copyFileSync(join(mac, "collection.anki2"), join(tablet, "collection.anki2"));
  const token = credential();
  const invite = credential();
  await manage(owner, { action: "invite", token: invite });
  const grant = await fetch(new URL("/v1/pair", config.url), {
    method: "POST",
    headers: { Authorization: "Bearer " + invite, "Content-Type": "application/json" },
    body: JSON.stringify({ client: "ios", verifier: verifier(token) }),
    signal: signal(),
  });
  assert.equal(grant.status, 204);
  const a = connect(mac),
    b = connect(phone),
    c = connect(tablet, undefined, token);
  const ids = a.db.query("SELECT id FROM cards ORDER BY id").map(([id]) => Number(id));
  const at = Date.now() - 10000;
  const mediaConfig = { Mac: config, phone: configFor(phone), tablet: { ...config, token } };
  return { a, b, c, ids, at, key: config.key, mediaConfig, reopen: () => connect(phone) };
}

export type Peer = Awaited<ReturnType<typeof devices>>["a"];
