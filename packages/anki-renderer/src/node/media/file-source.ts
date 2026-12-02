import { constants, type BigIntStats } from "node:fs";
import { open, stat } from "node:fs/promises";

export function sameMediaFile(a: BigIntStats, b: BigIntStats) {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.ctimeNs === b.ctimeNs &&
    a.mtimeNs === b.mtimeNs &&
    a.size === b.size
  );
}

// The picker can return a symlink. Collection entries must be regular files.
export async function* readMediaFile(path: string, followLinks: boolean) {
  const flags =
    constants.O_RDONLY |
    (constants.O_NONBLOCK ?? 0) |
    (followLinks ? 0 : (constants.O_NOFOLLOW ?? 0));
  const file = await open(path, flags);
  try {
    const before = await file.stat({ bigint: true });
    if (!before.isFile()) throw Error("Choose a regular media file.");
    yield* file.createReadStream({ autoClose: false });
    const after = followLinks
      ? await stat(path, { bigint: true })
      : await file.stat({ bigint: true });
    if (!sameMediaFile(before, after)) throw Error("The file changed while it was being read.");
  } finally {
    await file.close();
  }
}
