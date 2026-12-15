// Build the workload before enabling capture. Seeding a million log rows
// through an already paired profile would measure an initial import, not
// steady navigation. Every mode starts from the same closed SQLite image.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { seedBrowserLibrary } from "../../../../packages/collection/test/fixtures/browser-library.ts";
import type { fixture } from "../fixture.ts";

export type Mode = "local" | "healthy" | "offline" | "stalled";

export function seed(folder: string, historyEnd = Date.now()) {
  const path = join(folder, "baseline.anki2");
  using db = openCollection(path, { create: true });
  seedBrowserLibrary(db);
  // Spread ten reviews per card across the preceding year. All dates
  // are distinct and the card IDs refer to real rows in this collection.
  db.query(
    `INSERT INTO revlog WITH RECURSIVE series(i) AS
    (SELECT 0 UNION ALL SELECT i+1 FROM series WHERE i<999999)
    SELECT ? - (1000000-i)*31000,(SELECT min(id) FROM cards)+i%100000,-1,3,14,7,2500,6000,1 FROM series`,
    [historyEnd],
  );
  db.query("UPDATE cards SET type=2,queue=2,reps=10,ivl=14,factor=2500,due=0");
  assert.deepEqual(
    db.query(
      "SELECT (SELECT count(*) FROM decks),(SELECT count(*) FROM cards),(SELECT count(*) FROM revlog)",
    ),
    [[500, 100000, 1000000]],
  );
  return path;
}

export async function profile(group: ReturnType<typeof fixture>, source: string, mode: Mode) {
  const folder = join(group.mac, mode);
  mkdirSync(folder);
  const path = join(folder, "collection.anki2");
  copyFileSync(source, path);
  const server = mode === "local" ? undefined : await group.startRelay();
  if (server) {
    if (mode !== "healthy") await server.close();
    using db = openCollection(path);
    db.invoke("OrbitSync", { action: "enable", key: group.config.key });
    writeFileSync(
      join(folder, "orbit-sync.json"),
      JSON.stringify({ ...group.config, url: server.url }),
      { mode: 0o600 },
    );
  }
  return { databasePath: path, close: server?.close };
}
