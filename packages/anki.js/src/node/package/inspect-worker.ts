import { constants, type BigIntStats } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workerData, parentPort } from "node:worker_threads";
import type { PackageFileIdentity } from "../../types.ts";
import type { InspectionOptions } from "./inspect.ts";
import { extractDatabase } from "./archive.ts";
import { collectionCounts } from "./database.ts";

const { path, maxDatabaseBytes, expectedFile } = workerData as Required<
  Pick<InspectionOptions, "maxDatabaseBytes">
> &
  InspectionOptions & { path: string };
function verify(stat: BigIntStats, expected: PackageFileIdentity | BigIntStats) {
  const sameTimestamp =
    "ctimeNs" in expected
      ? String(stat.ctimeNs) === String(expected.ctimeNs)
      : String(stat.birthtimeNs) === expected.birthtimeNs;
  const fields = ["dev", "ino", "size", "mtimeNs"] as const;
  if (!sameTimestamp || fields.some((key) => String(stat[key]) !== String(expected[key])))
    throw Error("The selected package changed. Select it again.");
}
async function inspect() {
  const file = await open(
    path,
    constants.O_RDONLY | (expectedFile ? (constants.O_NOFOLLOW ?? 0) : 0),
  );
  try {
    const stat = await file.stat({ bigint: true });
    if (!stat.isFile()) throw Error("Choose an Anki package file.");
    if (expectedFile) verify(stat, expectedFile);
    const directory = await mkdtemp(join(tmpdir(), "orbit-package-"));
    try {
      const database = join(directory, "collection.sqlite");
      const archive = await extractDatabase(file, Number(stat.size), database, maxDatabaseBytes);
      verify(await file.stat({ bigint: true }), stat);
      return { ...archive, counts: collectionCounts(database) };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  } finally {
    await file.close();
  }
}
parentPort!.postMessage(await inspect());
