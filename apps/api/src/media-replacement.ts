import { requireCurrentMedia } from "./media-context.ts";
import { readMediaFile } from "@orbit/anki-renderer/node";
import {
  lstatSync,
  renameSync,
  rmdirSync,
  statSync,
  utimesSync,
  createWriteStream,
  type BigIntStats,
} from "node:fs";
import { lstat, mkdtemp, rm, stat, utimes } from "node:fs/promises";
import { extname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Call, Commands } from "@orbit/contracts";
import { checkMediaName } from "./collection-media.ts";
import { mediaVersion } from "./media-inventory.ts";

type Context = Commands["noteMediaContext"]["output"];
type Selection = Commands["replaceMedia"]["input"];
const stale = "The attachment changed. Refresh the library before replacing it.";

function verifyTarget(info: BigIntStats, context: Context, selection: Selection) {
  if (
    !info.isFile() ||
    mediaVersion(context.collectionId, selection.name, info) !== selection.version
  )
    throw new Error(stale);
}

function publish(
  staged: string,
  folder: string,
  path: string,
  context: Context,
  selection: Selection,
  previousDirectoryTime: number,
) {
  // Keep Orbit requests from interleaving the final version check and atomic rename.
  verifyTarget(lstatSync(path, { bigint: true }), context, selection);
  const beforePublish = Math.floor(statSync(context.directory).mtimeMs / 1000);
  renameSync(staged, path);
  rmdirSync(folder);
  // Anki checks directory and file mtimes in whole seconds when discovering local changes.
  const published = statSync(context.directory);
  const second = Math.floor(published.mtimeMs / 1000);
  if (second === beforePublish || second === previousDirectoryTime)
    utimesSync(
      context.directory,
      published.atime,
      Math.max(previousDirectoryTime, beforePublish, second) + 1,
    );
}

export async function replaceMedia(call: Call, selection: Selection) {
  const { profile, name } = selection;
  checkMediaName(name);
  if (name.startsWith(".")) throw new Error("Invalid collection media filename.");
  const context = await call("noteMediaContext", {});
  if (context.profile !== profile) throw new Error("Reopen media in the current profile.");
  const path = join(context.directory, name);
  const original = await lstat(path, { bigint: true });
  verifyTarget(original, context, selection);
  const source = await call("chooseMediaFile", {
    profile,
    collectionId: context.collectionId,
    name,
  });
  if (!source) return null;
  if (extname(source).toLowerCase() !== extname(name).toLowerCase())
    throw new Error("Choose a replacement with the same file extension.");

  await requireCurrentMedia(call, context);
  const previousDirectoryTime = Math.floor((await stat(context.directory)).mtimeMs / 1000);
  const folder = await mkdtemp(join(context.directory, ".orbit-replace-"));
  const staged = join(folder, "attachment");
  try {
    await pipeline(
      readMediaFile(source, true),
      createWriteStream(staged, { flags: "wx", mode: 0o600 }),
    );
    const stamp = Math.max(
      Math.floor(Date.now() / 1000),
      Number(original.mtimeNs / 1_000_000_000n) + 1,
    );
    await utimes(staged, stamp, stamp);
    await requireCurrentMedia(call, context);
    publish(staged, folder, path, context, selection, previousDirectoryTime);
    return name;
  } catch (error) {
    await rm(folder, { recursive: true, force: true });
    throw error;
  }
}
