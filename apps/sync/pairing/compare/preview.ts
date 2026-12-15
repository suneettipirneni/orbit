// Keep both original profiles entirely outside the write
// path. A read-only SQLite backup includes committed WAL pages, unlike
// copying collection.anki2 directly. Only the scratch copies may have
// their metadata collations adapted for the bundled SQLite reader.
//
//   first  -> snapshot + media inventory ----+
//                                            +-> counts + review token
//   second -> snapshot + media inventory ----+
//                   |
//                   +-> selected APKG only after repeating the comparison

import { mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { enableSnapshotMetadataScans } from "../../../../packages/anki-renderer/src/node/package/snapshot-collation.ts";
import { readStudySeed } from "../../../../packages/collection/src/native/study-set-storage.ts";
import { Identities } from "./identity.ts";
import { digest } from "../format.ts";
import { snapshotSource } from "../source.ts";
import { readCollection } from "./collection.ts";
import { fingerprint, inventory } from "./files.ts";
import { compareStudy } from "./selection.ts";
import { exportUnique, planPackage, type ExportRequest } from "./export.ts";

async function snapshot(source: string, file: string) {
  if (basename(source) !== "collection.anki2") throw Error("Choose a collection.anki2 file.");
  await snapshotSource(source, file);
  const hash = await fingerprint(file);
  using db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA trusted_schema=OFF");
  enableSnapshotMetadataScans(db);
  // Study sets live beside a local collection. Bind this specific
  // membership to the preview too. Enrollment uses only the sets of
  // the chosen seed. Never fold another profile's sets into the APKG.
  const created = Number(db.prepare("SELECT crt FROM col").get()!.crt);
  const sets = readStudySeed(source, created);
  const groups = new Identities<string>();
  for (const { id, name, refs } of sets) groups.add(id, JSON.stringify([name, refs]));
  return { signature: digest(Buffer.from(JSON.stringify([hash, sets]))), groups };
}

function study(left: string, right: string, only?: readonly number[]) {
  const options = { readOnly: true, allowExtension: false };
  using a = new DatabaseSync(left, options);
  using b = new DatabaseSync(right, options);
  for (const db of [a, b]) db.exec("PRAGMA trusted_schema=OFF");
  return compareStudy(readCollection(a), readCollection(b), only);
}

export async function compareLibraries(
  first: string,
  second: string,
  request?: ExportRequest,
  only?: readonly number[],
) {
  const scratch = await mkdtemp(join(tmpdir(), "orbit-compare-"));
  try {
    const left = join(scratch, "first.sqlite");
    const right = join(scratch, "second.sqlite");
    const leftProfile = await snapshot(first, left);
    const rightProfile = await snapshot(second, right);
    const studySets = leftProfile.groups.compare(rightProfile.groups, (x, y) => x === y);
    const { ids, summary } = study(left, right, only);
    const base = join(dirname(first), "collection.media");
    const incoming = join(dirname(second), "collection.media");
    const a = await inventory(base);
    const b = await inventory(incoming);
    const plan = await planPackage(right, ids, a, b);
    const media = a.files.compare(b.files, (x, y) => x === y);
    // This is a stale-preview check, not an account credential. Order
    // matters. Swapping the two files changes what "unique" means.
    const token = digest(
      Buffer.from(
        JSON.stringify([
          "orbit-compare-v1",
          leftProfile.signature,
          rightProfile.signature,
          a.signature,
          b.signature,
          ids,
        ]),
      ),
    );
    const preview = { ...summary, studySets, media, packageMedia: plan.media, token };
    if (!request) return { preview, ids };
    if (request.token !== token)
      throw Error("The comparison changed. Preview both libraries again.");
    const archive = await exportUnique(request.output, plan, summary.selected);
    return { preview, ids, archive };
  } finally {
    await rm(scratch, { force: true, recursive: true });
  }
}
