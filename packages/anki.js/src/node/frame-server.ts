import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat, realpath } from "node:fs/promises";
import { dirname, extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";

const resources = fileURLToPath(new URL("../../frame/", import.meta.url));
const runtimeFile =
  /^\/(?:css\/reviewer\.css|js\/(?:reviewer\.js|mathjax\.js|vendor\/mathjax\/[a-zA-Z0-9._/-]+))$/;
const mime: Record<string, string> = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
};

async function sendFile(req: IncomingMessage, res: ServerResponse, path: string) {
  const file = await stat(path);
  if (!file.isFile()) {
    res.writeHead(404).end();
    return;
  }
  const headers = {
    "Content-Type": mime[extname(path).toLowerCase()] || "application/octet-stream",
    "Accept-Ranges": "bytes",
  };
  let start = 0,
    end = file.size - 1;
  if (req.headers.range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, file.size - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(Number(match[2]), end);
    }
    if (!match || (!match[1] && !match[2]) || start > end) {
      res.writeHead(416, { "Content-Range": "bytes */" + file.size }).end();
      return;
    }
    res.writeHead(206, {
      ...headers,
      "Content-Range": `bytes ${start}-${end}/${file.size}`,
      "Content-Length": end - start + 1,
    });
  } else res.writeHead(200, { ...headers, "Content-Length": file.size });
  if (req.method === "HEAD" || !file.size) {
    res.end();
    return;
  }
  await pipeline(createReadStream(path, { start, end }), res);
}

/** Start one isolated read-only origin for the current profile; close it on profile switch. */
export interface CardFrameOptions {
  /** Directory containing the collection's attachments. */
  mediaDirectory: string;
  /** Directory containing Anki's bundled rendering assets. */
  ankiAssetsDirectory: string;
  /** Origin allowed to communicate with the embedded frame. */
  parentOrigin: string;
  /** Hosts with switchable profiles can revoke access to an inactive collection. */
  mediaAvailable?: () => Promise<boolean>;
  /** Exact external origins for decks that use remote fonts, media or scripts. */
  resourceOrigins?: readonly string[];
  /** Exact HTTPS origins approved for fetch/XHR; does not permit remote scripts. */
  connectionOrigins?: readonly string[];
}

export async function startCardFrameServer(options: CardFrameOptions) {
  const parent = new URL(options.parentOrigin);
  if (!["http:", "https:"].includes(parent.protocol) || parent.origin !== options.parentOrigin)
    throw new Error("Supply the exact HTTP(S) workspace origin.");
  const validateOrigin = (value: string) => {
    const url = new URL(value);
    if (url.origin !== value || url.protocol !== "https:")
      throw new Error("Supply an exact HTTPS resource origin.");
    return value;
  };
  const extra = (options.resourceOrigins || []).map(validateOrigin);
  const connections = (options.connectionOrigins || []).map(validateOrigin);
  const [media, runtime] = await Promise.all([
    realpath(options.mediaDirectory),
    realpath(options.ankiAssetsDirectory),
  ]);
  const prefix = "/" + randomBytes(24).toString("hex") + "/";
  let origin = "";
  const server = createServer(async (req, res) => {
    try {
      if ("http://" + req.headers.host !== origin || !["GET", "HEAD"].includes(req.method || "")) {
        res.writeHead(403).end();
        return;
      }
      res.setHeader("Access-Control-Allow-Origin", "null");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-store");
      const sources = [origin, ...extra].join(" ");
      res.setHeader(
        "Content-Security-Policy",
        [
          "default-src 'none'",
          `frame-ancestors ${parent.origin}`,
          "base-uri 'none'",
          "form-action 'none'",
          `script-src ${sources} 'unsafe-inline'`,
          `style-src ${sources} 'unsafe-inline'`,
          `font-src ${sources} data:`,
          `img-src ${sources} data: blob:`,
          `media-src ${sources} blob: data:`,
          `connect-src ${[sources, ...connections].join(" ")}`,
        ].join("; "),
      );
      const path = decodeURIComponent(new URL(req.url || "/", origin).pathname);
      if (path === prefix + ".orbit-frame")
        return await sendFile(req, res, join(resources, "frame.html"));
      if (
        [
          "/bridge.js",
          "/scheduling.js",
          "/playback.js",
          "/study-face.css",
          "/review-edges.css",
          "/study-face.js",
        ].includes(path)
      )
        return await sendFile(req, res, join(resources, path.slice(1)));
      if (path.startsWith("/_anki/")) {
        const local = path.slice("/_anki".length);
        if (runtimeFile.test(local) && !local.includes("..")) {
          const file = await realpath(join(runtime, local));
          if (file.startsWith(runtime + sep)) return await sendFile(req, res, file);
        }
      } else if (path.startsWith(prefix)) {
        if (options.mediaAvailable && !(await options.mediaAvailable())) {
          res.writeHead(404).end();
          return;
        }
        const name = path.slice(prefix.length);
        if (name && !name.includes("/") && !name.includes("\\") && name !== "." && name !== "..") {
          const file = await realpath(join(media, name));
          if (dirname(file) === media) return await sendFile(req, res, file);
        }
      }
      res.writeHead(404).end();
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Frame server did not bind.");
  origin = "http://127.0.0.1:" + address.port;
  return {
    origin,
    frameUrl: origin + prefix + ".orbit-frame",
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
