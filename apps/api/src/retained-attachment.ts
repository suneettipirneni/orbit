// An authenticated download can select only a version in this profile's
// conflict history. Never let the renderer address a private object by
// path or digest alone. A later edit or deletion changes the working
// filename, so opening collection.media/<name> would return the wrong file.
import { openArchivedAttachment } from "@orbit/collection";
import type { ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import type { Call } from "@orbit/contracts";
import { requireCurrentMedia } from "./media-context.ts";

export async function serveRetainedAttachment(
  call: Call,
  input: { cursor: number; digest: string },
  response: ServerResponse,
) {
  if (
    !Number.isSafeInteger(input?.cursor) ||
    input.cursor < 1 ||
    input.cursor >= Number.MAX_SAFE_INTEGER ||
    typeof input.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(input.digest)
  )
    throw Error("Choose a retained attachment.");

  const { cursor, digest } = input;
  const context = await call("noteMediaContext", {});
  const {
    entries: [record],
  } = await call("orbitMediaConflictPage", { before: cursor + 1 });
  if (record?.cursor !== cursor || (record.previous !== digest && record.incoming !== digest))
    throw Error("This version is unavailable in this collection.");

  const { file, stat } = await openArchivedAttachment(context.directory, digest);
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
