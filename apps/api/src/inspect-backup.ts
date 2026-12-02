import { inspectAnkiPackage } from "@orbit/anki-renderer/node";
import type { Call, BackupDetails } from "@orbit/contracts";
import { statfs } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolveProfileBackup } from "./profile-backups.ts";

export async function inspectProfileBackup(call: Call, id: string): Promise<BackupDetails> {
  const { path, identity, verify } = await resolveProfileBackup(call, id);
  const { bavail, bsize } = await statfs(tmpdir());
  const { counts, mediaFiles } = await inspectAnkiPackage(path, {
    expectedFile: identity,
    maxDatabaseBytes: bavail * bsize,
  });
  // Discard results if the archive or the active profile changed during the read.
  await verify();
  return { counts, mediaFiles };
}
