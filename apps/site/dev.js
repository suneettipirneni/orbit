import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import release from "./api/release.js";

const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".mp4": "video/mp4",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};
createServer(async (request, response) => {
  const path = URL.parse(request.url, "http://localhost")?.pathname;
  if (!path) return response.writeHead(400).end();
  if (path === "/api/release") return release(request, response);
  try {
    const file = path === "/" ? "/index.html" : path;
    const content = await readFile(new URL("./public" + file, import.meta.url));
    response.setHeader("Content-Type", types[extname(file)] ?? "text/plain");
    // Match production byte serving for video seeking and Safari playback.
    if (file.endsWith(".mp4")) {
      response.setHeader("Accept-Ranges", "bytes");
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
      if (range) {
        const start = Number(range[1]);
        const end = Math.min(Number(range[2] || content.length - 1), content.length - 1);
        if (start > end)
          return response.writeHead(416, { "Content-Range": "bytes */" + content.length }).end();
        response.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${content.length}`,
          "Content-Length": end - start + 1,
        });
        return response.end(content.subarray(start, end + 1));
      }
    }
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
}).listen(4188, "127.0.0.1", () => console.log("http://127.0.0.1:4188"));
