// An authenticated download can select only a version in this profile's
// conflict history. Never let the renderer address a private object by
// path or digest alone. A later edit or deletion changes the working
// filename, so opening collection.media/<name> would return the wrong file.
import { openArchivedAttachment } from "@orbit/collection";
import type { ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { writeCollectionMedia } from "@orbit/anki-renderer/node";
import type { Call, Commands } from "@orbit/contracts";
import { requireCurrentMedia } from "./media-context.ts";

async function retainedVersion(
  call: Call,
  input: { cursor: number; digest: string },
  name?: string,
) {
  if (
    !Number.isSafeInteger(input?.cursor) ||
    input.cursor < 1 ||
    input.cursor >= Number.MAX_SAFE_INTEGER ||
    typeof input.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.digest)
  )
    throw Error("Choose a retained attachment.");

  // A field can recover a deletion that was never a file conflict.
  // Only field copies supply a filename. A generic download must still
  // match a row from the global conflict list.
  const { cursor, digest } = input;
  const context = await call("noteMediaContext", {});
  const {
    entries: [record],
  } = await call("orbitMediaConflictPage", { before: cursor + 1, name });
  if (name !== undefined && (record?.cursor !== cursor || record.name !== name))
    throw Error("Reopen the saved version for this attachment.");
  if (record?.cursor !== cursor || (record.previous !== digest && record.incoming !== digest))
    throw Error("This version is unavailable in this collection.");

  return { context, record };
}

// The field editor edits a draft. Only publish a new immutable copy here.
// The regular revision-checked note save decides whether the draft wins.
// A cancellation can leave an unused file, never a changed shared reference.
export async function copyRetainedAttachment(
  call: Call,
  input: Commands["copyRetainedAttachment"]["input"],
) {
  const { context, record } = await retainedVersion(call, input, input.name);
  if (context.naming !== "content" || record.name !== input.name)
    throw Error("Reopen the saved version for this attachment.");
  const { file } = await openArchivedAttachment(context.directory, input.digest);
  try {
    // Use a safe stem even for source-mode HTML or an unquoted src.
    // The normal writer appends the digest and refuses unrelated bytes.
    const ext = /\.([a-z0-9]{1,10})$/i.exec(record.name)?.[1] ?? "bin";
    const stem = "recovered-" + record.cursor;
    const prefix = record.name.toLowerCase().startsWith(stem + "-") ? "copy-" : "";
    const name = await writeCollectionMedia(
      context.directory,
      prefix + stem + "." + ext,
      file.createReadStream({ start: 0, autoClose: false }),
      {
        naming: "content",
        expectedDigest: input.digest,
        beforeCommit: () => requireCurrentMedia(call, context),
      },
    );
    return { name };
  } finally {
    await file.close();
  }
}

export async function serveRetainedAttachment(
  call: Call,
  input: { cursor: number; digest: string },
  response: ServerResponse,
) {
  const { context } = await retainedVersion(call, input);
  const { file, stat } = await openArchivedAttachment(context.directory, input.digest);
  try {
    await requireCurrentMedia(call, context);
    response.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": "attachment",
      "Content-Length": stat.size.toString(),
      "Cache-Control": "no-store",
    });
    await pipeline(file.createReadStream({ start: 0 }), response);
  } finally {
    await file.close();
  }
}
