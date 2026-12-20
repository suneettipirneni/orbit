import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { root, type WorkspaceCall } from "@orbit/collection";
import { serveNoteMedia } from "./note-media.ts";
import { workspaceServer } from "./commit-notices.ts";
import type { RouteContext } from "./route-context.ts";
import { dispatch } from "./dispatch.ts";

export async function createHttpServer(
  call: WorkspaceCall,
  context: RouteContext,
  getOrigin: () => string,
  token: string,
) {
  const { desktop } = context;
  const assets = new Map([
    ["/", ["index.html", "text/html; charset=utf-8"]],
    ["/review-summary", ["index.html", "text/html; charset=utf-8"]],
    ["/icon.svg", ["icon.svg", "image/svg+xml"]],
    ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
    ["/style.css", ["style.css", "text/css; charset=utf-8"]],
  ]);
  const buildAssets = join(root, "apps/web/dist/assets");
  for (const name of await readdir(buildAssets).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  })) {
    if (/^[\w-]+\.js$/.test(name))
      assets.set("/assets/" + name, ["assets/" + name, "text/javascript; charset=utf-8"]);
  }
  return workspaceServer(call, desktop, async (req, res) => {
    const origin = getOrigin();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; media-src 'self' blob:; frame-src http://127.0.0.1:*; frame-ancestors 'none'; base-uri 'none'",
    );
    const fail = (status: number, error: string) => {
      res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify({ error }));
    };
    if ("http://" + req.headers.host !== origin) return fail(403, "Invalid host.");
    const asset =
      desktop &&
      /^\/(study-review|card-preview\/[1-9]\d*|review-info\/(current|previous))$/.test(
        req.url?.split("?", 1)[0] ?? "",
      )
        ? assets.get("/")
        : assets.get(req.url ?? "");
    try {
      if (req.method === "GET" && asset) {
        const body = await readFile(join(root, "apps/web/dist", asset[0]));
        // Only content-hashed build chunks are shared between Orbit windows.
        if (/^assets\/[\w-]+-[\w-]{8}\.js$/.test(asset[0]))
          res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
        res.writeHead(200, { "Content-Type": asset[1] }).end(body);
        return;
      }
      const url = new URL(req.url ?? "/", origin);
      const media = url.pathname === "/note-media";
      if (!media && (req.method !== "POST" || req.url !== "/api")) return fail(404, "Not found.");
      if (
        req.headers.authorization !== "Bearer " + token ||
        (req.headers.origin && req.headers.origin !== origin)
      )
        return fail(403, "Open the link from the Orbit launcher.");
      if (media) {
        await serveNoteMedia(call, url.searchParams.get("name") ?? "", req, res);
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16 * 1024 * 1024) return fail(413, "Request too large.");
        chunks.push(chunk);
      }
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      await dispatch(context, body, res);
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      fail(400, error instanceof Error ? error.message : "Request failed.");
    }
  });
}
