import { basename } from "node:path";
import type { Call } from "@orbit/contracts";
import { readMediaFile, writeCollectionMedia } from "@orbit/anki-renderer/node";
import { requireCurrentMedia } from "./media-context.ts";

export async function storeAttachment(
  call: Call,
  name: string,
  chunks: AsyncIterable<Buffer> | Buffer[],
  limit: number,
) {
  const context = await call("noteMediaContext", {});
  return {
    name: await writeCollectionMedia(context.directory, name, chunks, {
      limit,
      naming: context.naming,
      beforeCommit: () => requireCurrentMedia(call, context),
    }),
  };
}

export async function addMedia(call: Call, profile: string) {
  const context = await call("noteMediaContext", {});
  if (context.profile !== profile) throw Error("Reopen media in the current profile.");
  const path = await call("chooseMediaFile", { profile, collectionId: context.collectionId });
  if (!path) return null;
  await requireCurrentMedia(call, context);
  return writeCollectionMedia(context.directory, basename(path), readMediaFile(path, true), {
    naming: context.naming,
    beforeCommit: () => requireCurrentMedia(call, context),
  });
}
