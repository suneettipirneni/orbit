import { copyRetainedAttachment } from "./retained-attachment.ts";
import { safeInteger } from "./validation.ts";
import { addMedia } from "./media-addition.ts";
import { replaceMedia } from "./media-replacement.ts";
import { listMedia } from "./media-inventory.ts";
import { noteImage } from "./note-image.ts";
import { reviewMediaReady } from "./collection-media.ts";
import type { RouteContext, RouteResult } from "./route-context.ts";

export function routeMedia(
  { call, desktop, thumbnails, reads, usageReader }: RouteContext,
  command: string,
  input?: Record<string, unknown>,
): RouteResult {
  if (command === "reviewMediaReady" && Array.isArray(input?.names))
    return reviewMediaReady(call, input.names);
  if (
    command === "noteImage" &&
    typeof input?.name === "string" &&
    (input.data === undefined || typeof input.data === "string")
  )
    return noteImage(call, { name: input.name, data: input.data });

  if (command === "copyRetainedAttachment") {
    if (!safeInteger(input?.cursor) || typeof input.digest !== "string")
      throw Error("Choose a retained attachment.");
    const { cursor, digest, name } = input;
    if (typeof name !== "string") throw Error("Reopen the saved version for this attachment.");
    return copyRetainedAttachment(call, { cursor, digest, name });
  }
  if (!desktop || typeof input?.profile !== "string") return;
  const { profile, name, version } = input;
  if (command === "listMedia") return listMedia(call, profile);
  if (command === "addMedia") return addMedia(call, profile);
  if (typeof name !== "string") return;
  if (command === "mediaThumbnail") return thumbnails.get(profile, name);
  if (command === "mediaUsage") return reads.run(() => usageReader.get(profile, name));
  if (command === "replaceMedia" && typeof version === "string")
    return replaceMedia(call, { profile, name, version });
}
