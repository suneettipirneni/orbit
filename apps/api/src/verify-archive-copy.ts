import { createHash } from "node:crypto";
import { createReadStream, type BigIntStats } from "node:fs";
import { stat } from "node:fs/promises";

const contentIdentity = ["dev", "ino", "size", "mtimeNs"] as const;

async function digest(path: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function verifyArchiveCopy(source: string, copy: string, before: BigIntStats) {
  const after = await stat(source, { bigint: true });
  if (contentIdentity.every((key) => before[key] === after[key])) {
    if (before.ctimeNs === after.ctimeNs) return;
    // Finder can update last-used metadata while delivering an open-file event.
    // A content write with a restored mtime can also change only ctime.
    const [sourceHash, copyHash] = await Promise.all([digest(source), digest(copy)]);
    const checked = await stat(source, { bigint: true });
    if (
      sourceHash === copyHash &&
      checked.ctimeNs === after.ctimeNs &&
      contentIdentity.every((key) => checked[key] === after[key])
    )
      return;
  }
  throw Error("The package changed while it was being read. Choose the file again.");
}
