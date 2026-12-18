// Use this path to create two replicas that can start from a common
// sample collection. Independently created empty databases can already
// disagree on generated IDs. Make one database first and copy that exact
// starting point. For an existing collection, enroll.ts also prepares a
// downloadable snapshot and the invitation needed by a new device.

import { randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { credential, provision } from "./pairing/grants.ts";
import { openCollection } from "../../packages/anki-core/src/index.ts";

export function setup(root: string, url = "http://127.0.0.1:4181/v1/changes") {
  const token = randomBytes(32).toString("hex");
  const key = randomBytes(32).toString("hex");
  mkdirSync(root, { mode: 0o700 });
  const relay = join(root, "relay");
  const mac = join(root, "mac", "User 1");
  const phone = join(root, "phone");
  for (const directory of [relay, mac, phone])
    mkdirSync(directory, { recursive: true, mode: 0o700 });
  writeFileSync(join(root, ".gitignore"), "*\n");
  const phoneConfig = { token: credential(), key, url };
  const owner = provision(root, url, token, phoneConfig.token);
  const seed = join(mac, "collection.anki2");
  {
    using db = openCollection(seed, { create: true });
    const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    for (const fields of [
      ["Closest star to Earth?", "The Sun"],
      ["Largest planet?", "Jupiter"],
      ["Earth’s natural satellite?", "The Moon"],
    ]) {
      const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = fields;
      db.invoke("AddNote", { note, deckId: "1" });
    }
    db.invoke("OrbitSync", { action: "enable", key });
  }
  copyFileSync(seed, join(phone, "collection.anki2"));
  const config = { token, key, url };
  for (const directory of [mac, phone])
    writeFileSync(
      join(directory, "orbit-sync.json"),
      JSON.stringify(directory === phone ? phoneConfig : config),
      { mode: 0o600 },
    );
  return { config, phoneConfig, owner, mac, phone, relay };
}

if (import.meta.main) {
  if (!process.argv[2]) throw Error("Pass a new directory for the sandbox.");
  const { mac, phone, relay } = setup(resolve(process.argv[2]), process.argv[3]);
  console.log("Created isolated Orbit replicas.", { mac, phone, relay });
}
