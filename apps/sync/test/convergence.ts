import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { CoreCollection } from "@orbit/anki-core";
import type { devices } from "./three-devices.ts";

type Peer = Awaited<ReturnType<typeof devices>>["a"];

// Compare the facts a new device must learn. A card's ID identifies the
// same card on every copy, but an undo step, upload sequence or receipt
// belongs to just one device. Even the order of physical SQLite rows can
// depend on which writer started offline. Project the shared fields and
// sort by their logical keys before hashing.
//
//   same log position + empty queues
//                 |
//   ordered rows by domain -> SHA-256 -> compare each domain separately
//
// A single digest for the entire database would include caches and
// credentials and would not tell us where to look after a mismatch.
const projections = {
  schedules:
    "SELECT id,nid,did,ord,type,queue,due,ivl,factor,reps,lapses,left,odue,odid,flags,data FROM cards ORDER BY id",
  reviews: "SELECT id,cid,ease,ivl,lastIvl,factor,time,type FROM revlog ORDER BY id",
  decks: "SELECT id,name,common,kind FROM decks ORDER BY id",
  content: "SELECT id,guid,mid,tags,flds,flags,data FROM notes ORDER BY id",
  tombstones: "SELECT type,oid FROM graves ORDER BY type,oid",
  conflicts: "SELECT cursor,id,body FROM orbit_conflicts ORDER BY cursor",
  decisions: "SELECT id,choice,version FROM orbit_resolutions ORDER BY id",
  versions: "SELECT resource,op FROM orbit_versions ORDER BY resource",
  history: "SELECT cursor,id FROM orbit_received ORDER BY cursor",
};

function digest(value: string | Buffer) {
  return createHash("sha256").update(value).digest("hex");
}

export function hashes(db: CoreCollection) {
  const result: Record<string, string> = {};
  for (const [name, query] of Object.entries(projections))
    result[name] = digest(JSON.stringify(db.query(query)));
  // The note fields above include the actual image and sound references.
  // Matching references alone would miss missing, stale or corrupt files.
  const files = readdirSync(db.mediaDirectory)
    .sort()
    .map((name) => [name, digest(readFileSync(join(db.mediaDirectory, name)))]);
  result.media = digest(JSON.stringify(files));
  return result;
}

export function assertConverged(peers: Peer[], cursor: number, reference?: Record<string, string>) {
  for (const peer of peers) {
    const state = peer.status();
    assert.equal(state.cursor, cursor);
    assert.equal(state.pending, 0);
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_shadow"), []);
    assert.deepEqual(peer.db.query("SELECT * FROM orbit_media_jobs"), []);
    const current = hashes(peer.db);
    reference ??= current;
    for (const key of Object.keys(current))
      assert.equal(
        current[key],
        reference[key],
        key + " diverged at collection position " + cursor,
      );
  }
}
