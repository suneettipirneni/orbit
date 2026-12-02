import { unpackCollectionPackage } from "@orbit/anki-renderer/node";
import { resolveProfileBackup } from "@orbit/api";
import type { Call, Commands } from "@orbit/contracts";
import { realpath, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  commitInstall,
  createRestoreStage,
  installCollection,
  rollbackInstall,
} from "./collection-install.ts";

export function collectionPackage(path: string) {
  return /(?:\.colpkg$|^collection\.apkg$|^backup-.*\.apkg$)/i.test(basename(path));
}

export async function replaceCollection(
  source: { path: string } | { backupId: string },
  context: Commands["transferContext"]["output"],
  call: Call,
  check: () => void,
  protect: (operation: () => Promise<void>) => Promise<void>,
  confirm: (prompt: Commands["confirmTransfer"]["input"]) => Promise<boolean>,
) {
  const { profile, folder } = context;
  const backup = "backupId" in source;
  const archive = backup
    ? await resolveProfileBackup(call, source.backupId)
    : { path: await realpath(source.path), identity: undefined, verify: undefined };
  const { path, identity } = archive;
  check();
  if (
    !backup &&
    !(await confirm({
      profile,
      collectionId: context.collectionId,
      title: "Replace collection?",
      message:
        "Replace the collection in " +
        profile +
        " with " +
        basename(path) +
        "? Orbit will first back up the current collection.",
      action: "Replace collection",
    }))
  )
    return false;
  check();
  const stage = await createRestoreStage(folder);
  let clean = true;
  try {
    await unpackCollectionPackage({
      packagePath: path,
      expectedFile: identity,
      outputDirectory: join(stage, "incoming"),
      markSchemaModified: true,
    });
    check();
    if (archive.verify) {
      const accepted = await confirm({
        profile,
        collectionId: context.collectionId,
        title: "Restore backup?",
        message: `Restore ${basename(path)} to ${profile}? Changes since this backup will be lost. Automatic sync and backups resume after restarting Orbit.`,
        action: "Restore backup",
      });
      if (!accepted) return false;
      await archive.verify();
      check();
    }
    await protect(async () => {
      await call("releaseCollectionForImport", {
        profile,
        collectionId: context.collectionId,
        backup,
      });
      try {
        await installCollection(folder, stage);
        await call("resumeImportedCollection", { profile, restoredBackup: backup });
      } catch (error) {
        // Preserve recovery evidence if rollback or reopen itself cannot finish.
        clean = false;
        await rollbackInstall(folder, stage);
        await call("resumeImportedCollection", { profile });
        clean = true;
        throw error;
      }
      clean = false;
      await commitInstall(stage);
      clean = true;
    });
  } finally {
    if (clean) await rm(stage, { recursive: true, force: true });
  }
  return true;
}
