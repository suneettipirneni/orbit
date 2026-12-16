import { DurableObject } from "cloudflare:workers";
import { Access, type Enrollment, type Command } from "./access";
import { Blobs } from "./blobs";
import { Readers, requireThat, body } from "./common";
import { append, compatible, head, install, page, type Exchange, type Stream } from "./log";
import { currentProtocol } from "./versions";
import { decode } from "../dist/orbit_sync.js";

import { Accounts } from "./accounts";
import { policy } from "../../accounts/handler.ts";
export { Accounts };
export type Env = {
  ACCOUNTS: DurableObjectNamespace<Accounts>;
  ASSETS: Fetcher;
  BETA_EMAILS?: string;
  EMAIL: SendEmail;
  EMAIL_FROM: string;
  COLLECTIONS: DurableObjectNamespace<Collection>;
  BLOBS: R2Bucket;
};

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") return new Response(null, { status: 204 });
    // Never let an HTTP request initialize the passkey origin or set
    // non-secure cookies for the production account directory.
    if (url.protocol !== "https:" && !["127.0.0.1", "localhost"].includes(url.hostname))
      return new Response(null, { status: 403 });
    try {
      if (url.pathname.startsWith("/api/"))
        return await env.ACCOUNTS.getByName(url.hostname).fetch(request);
      if (["/", "/account.js", "/account.css", "/icon.svg"].includes(url.pathname) && env.ASSETS) {
        const asset = await env.ASSETS.fetch(request);
        const result = new Response(asset.body, asset);
        result.headers.set("content-security-policy", policy);
        result.headers.set("x-content-type-options", "nosniff");
        result.headers.set("referrer-policy", "no-referrer");
        result.headers.set("cache-control", "no-store");
        return result;
      }
      const route = /^(\/c\/[a-f0-9]{64})?\/v1\//.exec(url.pathname);
      if (!route) return new Response(null, { status: 404 });
      if (!request.headers.has("authorization")) return new Response(null, { status: 401 });
      return await env.COLLECTIONS.getByName(url.hostname + (route[1] ?? "")).fetch(request);
    } catch {
      // Initialization can fail before Collection.fetch runs, for example
      // between deploying the Worker and uploading the first enrollment.
      return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
    }
  },
} satisfies ExportedHandler<Env>;

export class Collection extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private readers = { changes: new Readers(), media: new Readers() };
  private access!: Access;
  private blobs!: Blobs;
  private directory?: { host: string; id: string };

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const host = ctx.id.name;
      requireThat(host, 503);
      this.blobs = new Blobs(env.BLOBS, host);
      const [origin, id] = host.split("/c/");
      if (id) this.directory = { host: origin, id };
      if (
        !this.sql
          .exec("SELECT name FROM sqlite_master WHERE type='table' AND name='service'")
          .toArray().length
      ) {
        const seed = await env.BLOBS.get(host + "/enrollment.json");
        requireThat(seed && seed.size < 65536, 503);
        const enrollment = await seed.json<Enrollment>();
        // The original unscoped endpoint is reserved for the legacy demo.
        // A scoped enrollment can never fall back to token-only access.
        requireThat(Boolean(id) === Boolean(enrollment.userId), 503);
        ctx.storage.transactionSync(() => {
          if (id) {
            this.sql.exec("CREATE TABLE binding(userId TEXT NOT NULL,name TEXT NOT NULL)");
            this.sql.exec(
              "INSERT INTO binding VALUES(?,?)",
              enrollment.userId,
              enrollment.name ?? "My collection",
            );
          }
          Access.install(this.sql, enrollment, host);
          install(this.sql);
        });
      }
      const registry = this.sql.exec("SELECT host,generation FROM service").one();
      requireThat(registry.host === host, 503);
      this.access = new Access(this.sql, String(registry.generation));
      if (id) {
        const binding = this.sql.exec("SELECT userId,name FROM binding").one();
        await env.ACCOUNTS.getByName(origin).bind(id, String(binding.userId), String(binding.name));
      }
    });
  }

  // Internal RPC only. The directory looks up the collection by authenticated
  // user before calling this. Never return the bearer tokens or signatures.
  grants() {
    return this.sql
      .exec(`SELECT g.verifier AS hash,g.client,i.verifier AS invitation,g.created,g.seen,
    CASE WHEN g.role='invite' AND g.seen<=unixepoch()-86400 THEN 'expired'
         WHEN g.role='device' AND g.seen<=unixepoch()-2592000 THEN 'paused'
         ELSE 'available' END AS status
    FROM grants g LEFT JOIN grants i ON i.claimed=g.verifier AND i.role='invite'
    WHERE g.revoked=0 AND g.claimed IS NULL ORDER BY g.created,g.rowid`)
      .toArray() as import("../../accounts/approvals.ts").Grant[];
  }

  private async check(request: Request, role: "device" | "owner" | "invite") {
    if (!this.directory) {
      this.access.authorize(request, role);
      return;
    }
    const hash = this.access.authorize(request, role, false);
    const { host, id } = this.directory;
    const grant = this.sql.exec("SELECT issuer FROM grants WHERE verifier=?", hash).one();
    // Device approval follows the invitation through its one successful claim.
    requireThat(
      await this.env.ACCOUNTS.getByName(host).approved(id, String(grant.issuer || hash)),
      401,
    );
    // A revoke could have landed during the RPC. Only a fully authorized
    // request may keep an otherwise idle device alive.
    this.access.authorize(request, role);
  }

  async fetch(request: Request) {
    try {
      const result = await this.route(request);
      result.headers.set("cache-control", "no-store, no-transform");
      return result;
    } catch (error) {
      const status = typeof error === "number" ? error : error instanceof SyntaxError ? 400 : 503;
      const headers = new Headers({ "cache-control": "no-store" });
      if (status === 426) headers.set("orbit-protocol", String(currentProtocol));
      return new Response(null, { status, headers });
    }
  }

  private async route(request: Request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/c\/[a-f0-9]{64}\//, "/");
    const post = request.method === "POST";
    if (path === "/v1/changes" || path === "/v1/media") {
      requireThat(post, 405);
      return this.exchange(request, path === "/v1/media" ? "media" : "changes");
    }
    if (path.startsWith("/v1/objects/")) {
      requireThat(request.method === "GET", 405);
      await this.check(request, "device");
      const bytes = await this.blobs.get("seed", path.slice("/v1/objects/".length));
      await this.check(request, "device");
      return new Response(bytes, {
        headers: {
          "content-type": "application/octet-stream",
          "content-encoding": "identity",
          "cache-control": "no-store, no-transform",
        },
      });
    }
    requireThat(["/v1/service", "/v1/sessions", "/v1/pair"].includes(path), 404);
    const role = path === "/v1/pair" ? "invite" : "owner";
    await this.check(request, role);
    if (path === "/v1/service" && request.method === "GET") {
      const { paused, revision } = this.sql.exec("SELECT paused,revision FROM service").one();
      const usage = (stream: Stream) => {
        const { cursor, checkpoint } = head(this.sql, stream);
        const bytes = this.sql
          .exec("SELECT coalesce(sum(size),0) bytes FROM changes WHERE stream=?", stream)
          .one().bytes;
        return {
          cursor,
          databaseBytes: bytes,
          checkpoint: paused && url.search === "?history=1" ? checkpoint : undefined,
        };
      };
      return Response.json({
        paused: !!paused,
        revision,
        collection: usage("changes"),
        media: usage("media"),
      });
    }
    requireThat(post, 405);
    const command: Command = JSON.parse(await body(request, 1024));
    requireThat(command && typeof command === "object");
    await this.check(request, role);
    const response = this.ctx.storage.transactionSync(() => {
      const verifier = this.access.authorize(request, role);
      if (path === "/v1/pair") this.access.claim(request, verifier, command);
      else if (path === "/v1/sessions") return Response.json(this.access.sessions(command));
      else {
        requireThat(typeof command.paused === "boolean" && Number.isSafeInteger(command.revision));
        requireThat(
          this.sql.exec(
            "UPDATE service SET revision=revision+(paused!=?),paused=? WHERE revision=?",
            +command.paused,
            +command.paused,
            command.revision,
          ).rowsWritten,
          409,
        );
      }
      return new Response(null, { status: 204 });
    });
    this.readers.changes.wake();
    this.readers.media.wake();
    return response;
  }

  private async exchange(request: Request, stream: Stream) {
    this.access.authorize(request, "device", false);
    const delta = request.headers.get("orbit-delta") === "1";
    const input: Exchange = JSON.parse(decode(await body(request, 8 * 1024 * 1024), delta));
    await this.check(request, "device");
    compatible(this.sql, stream, input);
    const readers = this.readers[stream];
    if (input.wait && !input.packets.length && head(this.sql, stream).cursor === input.cursor)
      await readers.wait(request.signal);
    const objects = await Promise.all(input.packets.map((p) => this.blobs.stage(p.body)));
    // Inline packets never leave the object. Recheck after a long poll or
    // R2 staging, where another session can revoke access during the wait.
    if (input.wait || objects.some((o) => o.inline === null)) await this.check(request, "device");
    const { tip, changed } = this.ctx.storage.transactionSync(() => {
      // Access may have changed while waiting on a body, poll or bucket.
      this.access.authorize(request, "device");
      return append(this.sql, stream, input, objects);
    });
    if (changed) readers.wake();
    const result = await page(this.sql, stream, input, tip, delta, this.blobs);
    await this.check(request, "device");
    return Response.json(result);
  }
}
