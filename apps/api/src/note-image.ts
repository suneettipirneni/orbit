import { extname } from "node:path";
import type { Call, Commands } from "@orbit/contracts";
import { storeAttachment } from "./media-addition.ts";
import { checkMediaName, openAttachment } from "./collection-media.ts";

const limit = 8 * 1024 * 1024;
const png = Buffer.from("89504e470d0a1a0a", "hex");

function imageType(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(png)) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  const header = bytes.toString("latin1", 0, 6);
  if (header === "GIF87a" || header === "GIF89a") return "gif";
  if (header.startsWith("RIFF") && bytes.toString("latin1", 8, 12) === "WEBP") return "webp";
  throw new Error("Choose a PNG, JPEG, GIF or WebP image.");
}

export async function noteImage(call: Call, { name, data }: Commands["noteImage"]["input"]) {
  checkMediaName(name);
  if (data !== undefined) {
    if (data.length > Math.ceil(limit / 3) * 4) throw new Error("Images must be 8 MiB or smaller.");
    // Buffer.from accepts malformed base64. Validate before committing an attachment.
    if (data.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data))
      throw new Error("Invalid base64 image.");
    const bytes = Buffer.from(data, "base64");
    if (bytes.length > limit) throw new Error("Images must be 8 MiB or smaller.");
    const kind = imageType(bytes);
    const extension = extname(name).slice(1).toLowerCase();
    return storeAttachment(
      call,
      extension === kind || (extension === "jpg" && kind === "jpeg") ? name : name + "." + kind,
      [bytes],
      limit,
    );
  }

  const { file, stat } = await openAttachment(call, name);
  try {
    if (stat.size > BigInt(limit)) throw new Error("Image unavailable.");
    const bytes = Buffer.alloc(Number(stat.size));
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new Error("Image changed while loading.");
      offset += bytesRead;
    }
    const after = await file.stat({ bigint: true });
    if (after.size !== stat.size || after.mtimeNs !== stat.mtimeNs)
      throw new Error("Image changed while loading.");
    return { url: "data:image/" + imageType(bytes) + ";base64," + bytes.toString("base64") };
  } finally {
    await file.close();
  }
}
