import { DatabaseSync } from "node:sqlite";
import { enableSnapshotMetadataScans } from "@orbit/anki.js/node/snapshot";
import { readStudySeed } from "../study-set-storage.ts";
import { readCollection } from "./collection.ts";
import { compareStudy } from "./selection.ts";

// Only adapt a private scratch database after the caller has fingerprinted
// the original snapshot. Both preview and export must see the same bytes.
export function prepareComparison(source: string, file: string) {
  using db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  enableSnapshotMetadataScans(db);
  // Study sets live beside a local collection. Bind this specific
  // membership to the preview too. Enrollment uses only the sets of
  // the chosen seed. Never fold another profile's sets into the APKG.
  const created = Number(db.prepare("SELECT crt FROM col").get()!.crt);
  return readStudySeed(source, created);
}

// Keep the two readers alive for the entire streaming history comparison.
// Return plain results so no iterator can escape its database lifetime.
export function compareSnapshots(left: string, right: string, only?: readonly number[]) {
  const options = { readOnly: true, allowExtension: false };
  using a = new DatabaseSync(left, options);
  using b = new DatabaseSync(right, options);
  for (const db of [a, b]) db.exec("PRAGMA trusted_schema=OFF");
  return compareStudy(readCollection(a), readCollection(b), only);
}

// Keep the comparison's export policy here and load the archive writer only on demand.
export async function prepareComparisonPackage(
  databasePath: string,
  outputPath: string,
  ids: number[],
) {
  if (!ids.length) return;
  const { prepareDeckPackage } = await import("@orbit/anki.js/node");
  return prepareDeckPackage({
    databasePath,
    outputPath,
    selection: { mode: "notes", ids },
    withScheduling: true,
    withDeckConfigs: false,
  });
}
