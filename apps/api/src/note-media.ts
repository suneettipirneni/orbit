import type { IncomingMessage, ServerResponse } from "node:http";
import { extname } from "node:path";
import { pipeline } from "node:stream/promises";
import type { Call } from "@orbit/contracts";
import { storeAttachment } from "./media-addition.ts";
import { checkMediaName, openAttachment } from "./collection-media.ts";

import formats from "@orbit/collection/media-types.json" with { type: "json" };

const mimeTypes: Readonly<Record<string, string>> = formats;

export async function serveNoteMedia(
  call: Call,
  name: string,
  req: IncomingMessage,
  res: ServerResponse,
) {
  checkMediaName(name);
  const mime = mimeTypes[extname(name).toLowerCase()];
  if (!mime) throw new Error("Choose a supported audio or video file.");
  if (req.method === "GET") {
    const { file } = await openAttachment(call, name);
    try {
      res.setHeader("Content-Type", mime);
      res.setHeader("Content-Disposition", "attachment");
      await pipeline(file.createReadStream(), res);
    } finally {
      await file.close();
    }
    return;
  }
  if (req.method !== "POST") throw new Error("Unsupported media operation.");
  const media = await storeAttachment(call, name, req, 100 * 1024 * 1024);
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(media));
}
