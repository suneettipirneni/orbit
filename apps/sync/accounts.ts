// The account service is separate from both the private study API and
// the encrypted data plane. Only the relay reads a live approval.
import { bearer } from "better-auth/plugins/bearer";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { loginMethods, passkeys, removePasskey, signup } from "./accounts/passkeys.ts";
import { authorize, bind, collections, initialize, renameDevice } from "./accounts/registry.ts";

const assets = new Map([
  ["/", ["./dist/accounts/index.html", "text/html; charset=utf-8"]],
  ["/account.js", ["./dist/accounts/account.js", "text/javascript; charset=utf-8"]],
  ["/account.css", ["./dist/accounts/account.css", "text/css"]],
  ["/icon.svg", ["../site/public/icon.svg", "image/svg+xml"]],
]);
const authPaths = new Set([
  "/api/auth/device/code",
  "/api/auth/device/token",
  "/api/auth/device/approve",
  "/api/auth/sign-up/email",
  "/api/auth/sign-in/email",
  "/api/auth/sign-out",
  "/api/auth/revoke-sessions",
  "/api/auth/passkey/generate-register-options",
  "/api/auth/passkey/generate-authenticate-options",
  "/api/auth/passkey/verify-registration",
  "/api/auth/passkey/verify-authentication",
  "/api/auth/passkey/update-passkey",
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
  const auth = betterAuth({
    appName: "Orbit Sync",
    database: db,
    baseURL: url.origin,
    secret,
    plugins: [
      passkeys(url),
      bearer(),
      deviceAuthorization({
        expiresIn: "5m",
        interval: "5s",
        validateClient: (id: string) => id === "orbit-desktop",
        verificationUri: url.origin + "/#desktop",
      }),
    ],
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    session: { expiresIn: 30 * 86400, disableSessionRefresh: true },
    rateLimit: { enabled: true, storage: "database" },
    advanced: { cookiePrefix: "orbit", ipAddress: { ipAddressHeaders: ["x-real-ip"] } },
    telemetry: { enabled: false },
  });
  await (await getMigrations(auth.options)).runMigrations();
  initialize(db);

  async function route(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    );
    const fail = (status: number) => res.writeHead(status).end();
    const json = (value: unknown) =>
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(value));
    if (req.headers.host !== url.host || (req.headers.origin && req.headers.origin !== url.origin))
      return fail(403);
    const path = req.url ?? "";
    const file = assets.get(path);
    if (file && req.method === "GET")
      return res
        .writeHead(200, { "Content-Type": file[1] })
        .end(readFileSync(new URL(file[0], import.meta.url)));
    // A desktop session uses its own bearer credential. Browser endpoints
    // cannot upgrade a desktop token to a passkey or another desktop session.
    const desktop = req.headers["x-orbit-desktop"] === "1";
    const exchange = path === "/api/auth/device/code" || path === "/api/auth/device/token";
    if (exchange && !desktop) return fail(403);
    if (
      desktop &&
      (req.headers.cookie ||
        (!exchange &&
          !["/api/account", "/api/access", "/api/devices/rename", "/api/auth/sign-out"].includes(
            path,
          )))
    )
      return fail(403);
    const headers = new Headers();
    if (desktop && !exchange) headers.set("authorization", req.headers.authorization ?? "");
    else if (!desktop) headers.set("cookie", req.headers.cookie ?? "");
    if (req.method === "POST") {
      if (
        req.headers.origin !== url.origin ||
        req.headers["content-type"]?.split(";")[0] !== "application/json"
      )
        return fail(403);
      const input = await body(req);
      if (input === undefined) return fail(413);
      let command;
      try {
        command = JSON.parse(input);
      } catch {
        return fail(400);
      }
      if (authPaths.has(path)) {
        headers.set("origin", url.origin);
        headers.set("content-type", "application/json");
        // The listener is loopback-only. An HTTPS reverse proxy must overwrite
        // X-Real-IP with the peer address, never append a client-supplied value.
        headers.set(
          "x-real-ip",
          (url.protocol === "https:" && req.headers["x-real-ip"]?.toString()) ||
            req.socket.remoteAddress ||
            "127.0.0.1",
        );
        // All browser operations, including challenge issuance, use
        // same-origin POST. Forward options as GET only inside Better Auth.
        const target = new URL(path, url);
        const options = path.startsWith("/api/auth/passkey/generate-");
        let payload = input;
        if (exchange) {
          // Do not accept a preselected user or extra scopes.
          payload = JSON.stringify({
            client_id: command?.client_id,
            device_code: command?.device_code,
            grant_type: command?.grant_type,
          });
        }
        if (path === "/api/auth/device/approve") {
          if (!(await auth.api.getSession({ headers }))) return fail(401);
          const code = String(command?.userCode ?? "")
            .trim()
            .toUpperCase();
          if (!/^[A-Z2-9]{8}$/.test(code)) return fail(400);
          // Claim the code with this session before approving it. The
          // public browser endpoint requires an explicit same-origin POST.
          const verify = new URL("/api/auth/device", url);
          verify.searchParams.set("user_code", code);
          const result = await auth.handler(new Request(verify, { headers }));
          if (!result.ok) return fail(result.status);
          const review = await result.json();
          if (review.status !== "pending" || review.client_id !== "orbit-desktop") return fail(403);
          payload = JSON.stringify({ userCode: code });
        }
        if (path.startsWith("/api/auth/passkey/")) {
          const session = await auth.api.getSession({ headers });
          if (path.endsWith("authentication") || path.endsWith("authenticate-options")) {
            if (session) return fail(409);
          } else {
            if (session && Date.now() - session.session.createdAt.getTime() > 60 * 60 * 1000)
              return fail(403);
            if (path.endsWith("register-options")) {
              if (!session) {
                const parsed = signup.safeParse(command?.signup);
                if (!parsed.success) return fail(401);
                target.searchParams.set("context", JSON.stringify(parsed.data));
              } else if (command?.signup) return fail(409);
            } else if (path.endsWith("verify-registration")) {
              payload = JSON.stringify({ response: command?.response, createSession: !session });
            } else if (typeof command?.name !== "string" || command.name.length > 60)
              return fail(400);
          }
        }
        if (path === "/api/auth/revoke-sessions") {
          const current = await auth.api.getSession({ headers });
          if (!current) return fail(401);
          // Invalidate outstanding approvals before ending every session.
          // Otherwise a desktop waiting to poll could still sign back in.
          db.prepare("DELETE FROM deviceCode WHERE userId=?").run(current.user.id);
        }
        const response = await auth.handler(
          new Request(target, options ? { headers } : { method: "POST", headers, body: payload }),
        );
        if (exchange)
          return res
            .writeHead(response.status, { "Content-Type": "application/json" })
            .end(await response.text());
        // Keep the cookie for a retry if the session store could not
        // complete sign-out. A cookie deletion alone cannot stop a relay.
        if (
          path === "/api/auth/sign-out" &&
          response.ok &&
          (await auth.api.getSession({ headers }))
        )
          return fail(503);
        res.setHeader("Set-Cookie", response.headers.getSetCookie());
        if (options && response.ok) return json(await response.json());
        // Only the HttpOnly cookie needs to leave this process.
        return res.writeHead(response.status).end();
      }
      const session = await auth.api.getSession({ headers });
      if (!session) return fail(401);
      const account = { userId: session.user.id, sessionId: session.session.id };
      if (path === "/api/passkeys/remove") {
        if (Date.now() - session.session.createdAt.getTime() > 60 * 60 * 1000) return fail(403);
        if (typeof command?.id !== "string" || !removePasskey(db, account.userId, command.id))
          return fail(409);
        return res.writeHead(204).end();
      }
      if (path !== "/api/access" && path !== "/api/devices/rename") return fail(404);
      if (typeof command?.collection !== "string" || typeof command.device !== "string")
        return fail(400);
      if (path === "/api/devices/rename") {
        if (typeof command.name !== "string" || command.name.length > 60) return fail(400);
        if (!renameDevice(db, account, command.collection, command.device, command.name.trim()))
          return fail(404);
        return res.writeHead(204).end();
      }
      if (typeof command.enable !== "boolean") return fail(400);
      if (!authorize(db, account, command.collection, command.device, command.enable))
        return fail(404);
      return res.writeHead(204).end();
    }
    if (req.method === "GET" && path === "/api/account") {
      const session = await auth.api.getSession({ headers });
      if (!session) return fail(401);
      const { id, email, name } = session.user;
      return json({
        id,
        email,
        name,
        ...loginMethods(db, id),
        collections: collections(db, { userId: id, sessionId: session.session.id }),
      });
    }
    return fail(404);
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
