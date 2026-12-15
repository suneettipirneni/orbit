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
import {
  Identities,
  snapshotSource,
  prepareComparison,
  compareSnapshots,
} from "@orbit/collection/native/replica";
import { digest } from "../format.ts";
import { fingerprint, inventory } from "./files.ts";
import { exportUnique, planPackage, type ExportRequest } from "./export.ts";

async function snapshot(source: string, file: string) {
  if (basename(source) !== "collection.anki2") throw Error("Choose a collection.anki2 file.");
  await snapshotSource(source, file);
  const hash = await fingerprint(file);
  const sets = prepareComparison(source, file);
  const groups = new Identities<string>();
  for (const { id, name, refs } of sets) groups.add(id, JSON.stringify([name, refs]));
  return { signature: digest(Buffer.from(JSON.stringify([hash, sets]))), groups };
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
    const { ids, summary } = compareSnapshots(left, right, only);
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
