import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import release from "./api/release.js";

const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webp": "image/webp",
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
    response.writeHead(200, { "Content-Type": types[extname(file)] ?? "text/plain" });
    response.end(content);
  } catch {
    response.writeHead(404).end();
  }
}).listen(4188, "127.0.0.1", () => console.log("http://127.0.0.1:4188"));
