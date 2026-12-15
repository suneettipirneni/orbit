// Build the workload before enabling capture. Seeding a million log rows
// through an already paired profile would measure an initial import, not
// steady navigation. Every mode starts from the same closed SQLite image.
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { seedBrowserLibrary } from "../../../../packages/collection/test/fixtures/browser-library.ts";
import type { fixture } from "../fixture.ts";
import { lossyRelay } from "../lossy-relay.ts";
import { reviewNetwork } from "../review-network.ts";

const standard = ["local", "healthy", "offline", "stalled", "lost-reply", "storm"] as const;
type Mode = (typeof standard)[number] | "packet-loss";
export const modes: readonly Mode[] = process.env.ORBIT_NETEM === "1" ? ["packet-loss"] : standard;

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
  const network =
    server && (mode === "lost-reply" || mode === "storm")
      ? await reviewNetwork(server.url, mode)
      : undefined;
  if (network) group.cleanup.push(network.close);
  const loss = server && mode === "packet-loss" ? lossyRelay(server.url) : undefined;
  if (loss) group.cleanup.push(loss.close);
  if (server) {
    if (mode === "offline" || mode === "stalled") await server.close();
    using db = openCollection(path);
    db.invoke("OrbitSync", { action: "enable", key: group.config.key });
    // Give the proxy a real upload to acknowledge. Change one flag before
    // launch so a retry cannot invalidate the grid during navigation.
    if (mode === "lost-reply" || mode === "packet-loss")
      db.query("UPDATE cards SET flags=1 WHERE id=(SELECT max(id) FROM cards)");
    writeFileSync(
      join(folder, "orbit-sync.json"),
      JSON.stringify({ ...group.config, url: loss?.url ?? network?.url ?? server.url }),
      { mode: 0o600 },
    );
  }
  return { databasePath: path, network, loss };
}
