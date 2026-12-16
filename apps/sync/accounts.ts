// The account service is separate from both the private study API and
// the encrypted data plane. Only the relay reads a live approval.
import { getMigrations } from "better-auth/db/migration";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createAuth, handleAccount, policy } from "./accounts/handler.ts";
import { bind, initialize, localRegistry } from "./accounts/registry.ts";
const assets = new Map([
  ["/", ["./dist/accounts/index.html", "text/html; charset=utf-8"]],
  ["/account.js", ["./dist/accounts/account.js", "text/javascript; charset=utf-8"]],
  ["/account.css", ["./dist/accounts/account.css", "text/css"]],
  ["/icon.svg", ["../site/public/icon.svg", "image/svg+xml"]],
]);
async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function accountServer(db: DatabaseSync, baseURL: string, secret: string) {
  const url = new URL(baseURL);
  if (
    url.href !== url.origin + "/" ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))
    )
  )
    throw Error("Set BETTER_AUTH_URL to an HTTPS origin or HTTP on localhost.");
  if (!secret || secret.trim().length < 32)
    throw Error("Set a random BETTER_AUTH_SECRET of at least 32 characters.");
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000");
  const auth = createAuth(db, url, secret);
  await (await getMigrations(auth.options)).runMigrations();
  initialize(db);

  async function route(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Security-Policy", policy);
    const fail = (status: number) => res.writeHead(status).end();
    if (req.headers.host !== url.host || (req.headers.origin && req.headers.origin !== url.origin))
      return fail(403);
    const path = req.url ?? "";
    const file = assets.get(path);
    if (file && req.method === "GET")
      return res
        .writeHead(200, { "Content-Type": file[1] })
        .end(readFileSync(new URL(file[0], import.meta.url)));
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers))
      if (typeof value === "string") headers.set(key, value);
    const response = await handleAccount(auth, db, localRegistry(db), url, {
      path,
      method: req.method ?? "",
      headers,
      body: () => body(req),
      ip:
        (url.protocol === "https:" && req.headers["x-real-ip"]?.toString()) ||
        req.socket.remoteAddress ||
        "127.0.0.1",
    });
    res.setHeader("Set-Cookie", response.headers.getSetCookie());
    res
      .writeHead(response.status, {
        "Content-Type": response.headers.get("content-type") ?? "application/json",
      })
      .end(await response.text());
  }
  return createServer((req, res) => {
    route(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(503);
      res.end();
    });
  });
}

if (import.meta.main) {
  const [, , action, path, directory, userId, name] = process.argv;
  process.umask(0o077);
  if (action === "bind" && path && directory && userId && name) {
    using db = new DatabaseSync(path);
    console.log("Linked collection", bind(db, directory, userId, name));
  } else if (action === "serve" && path) {
    const base = process.env.BETTER_AUTH_URL ?? "http://localhost:4182";
    const server = await accountServer(
      new DatabaseSync(path),
      base,
      process.env.BETTER_AUTH_SECRET ?? "",
    );
    server.listen(Number(process.env.ORBIT_ACCOUNT_PORT ?? 4182), "127.0.0.1", () =>
      console.log("Orbit Sync accounts at", base),
    );
  } else throw Error("Expected serve DATABASE or bind DATABASE RELAY_DIRECTORY ACCOUNT_ID NAME.");
}
