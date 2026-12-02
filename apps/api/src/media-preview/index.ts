import { extname } from "node:path";
import { Worker } from "node:worker_threads";
import type { Call, Commands } from "@orbit/contracts";
import { openAttachment } from "../collection-media.ts";
import { mediaKind } from "../media-inventory.ts";
import { waveform } from "./waveform.ts";
import { readBytes } from "./read-bytes.ts";

type Preview = Commands["mediaThumbnail"]["output"];

export function mediaPreviews(call: Call) {
  let tail = Promise.resolve();
  let closed = false;
  let worker: Worker | undefined;

  async function raster(bytes: Buffer<ArrayBuffer>) {
    if (closed) throw Error("The workspace closed.");
    const active = new Worker(new URL("./raster-worker.ts", import.meta.url), {
      execArgv: [],
      workerData: bytes,
      transferList: [bytes.buffer],
    });
    worker = active;
    const timeout = setTimeout(() => void active.terminate(), 30_000);
    try {
      return await new Promise<Preview>((resolve, reject) => {
        active.once("message", resolve);
        active.once("error", reject);
        active.once("exit", () => resolve({}));
      });
    } finally {
      clearTimeout(timeout);
      await active.terminate();
      worker = undefined;
    }
  }

  async function read(profile: string, name: string): Promise<Preview> {
    if (closed) throw Error("The workspace closed.");
    if (name.startsWith(".")) throw Error("Invalid collection media filename.");
    const { file, stat, context } = await openAttachment(call, name, profile);
    try {
      const size = Number(stat.size),
        suffix = extname(name).toLowerCase();
      let preview: Preview = {};
      if (suffix === ".wav") preview = await waveform(file, size);
      else if (suffix === ".txt") {
        const bytes = await readBytes(file, 0, Math.min(size, 1024));
        if (!bytes.includes(0))
          preview.excerpt = Array.from(bytes.toString("utf8").trim()).slice(0, 200).join("");
      } else if (suffix === ".svg" && size <= 1024 ** 2) {
        preview.url =
          "data:image/svg+xml;base64," + (await readBytes(file, 0, size)).toString("base64");
      } else if (mediaKind(name) === "Image" && size > 0 && size <= 256 * 1024 ** 2) {
        preview = await raster(await readBytes(file, 0, size));
      }
      const after = await file.stat({ bigint: true });
      if (after.ctimeNs !== stat.ctimeNs || after.size !== stat.size)
        throw Error("Attachment changed while loading.");
      const current = await call("noteMediaContext", {});
      if (current.collectionId !== context.collectionId || current.profile !== profile)
        throw Error("The open collection changed.");
      return preview;
    } finally {
      await file.close();
    }
  }
  return {
    get(profile: string, name: string) {
      if (mediaKind(name) !== "Image") return read(profile, name);
      // Queue before opening the file. A grid of large originals only occupies one decoder at a time.
      const next = tail.then(() => read(profile, name));
      tail = next.then(
        () => {},
        () => {},
      );
      return next;
    },
    async close() {
      closed = true;
      await worker?.terminate();
      await tail;
    },
  };
}
