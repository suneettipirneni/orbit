import { DurableObject } from "cloudflare:workers";
import { Access, type Enrollment, type Command } from "./access";
import { Blobs } from "./blobs";
import { Readers, requireThat } from "./common";
import { append, compatible, head, install, page, type Exchange, type Stream } from "./log";
import { currentProtocol } from "./versions";
import { decode } from "../dist/orbit_sync.js";

type Env = { COLLECTIONS: DurableObjectNamespace<Collection>; BLOBS: R2Bucket };

export default {
  async fetch(request: Request, env: Env) {
    const url = new URL(request.url);
    if (url.pathname === "/healthz") return new Response(null, { status: 204 });
    if (!url.pathname.startsWith("/v1/")) return new Response(null, { status: 404 });
    // Anonymous probes should never start an object or read the bucket.
    // The collection still verifies the credential and its role on every request.
    if (!request.headers.has("authorization")) return new Response(null, { status: 401 });
    // Pairing clients use absolute /v1 paths. Give each collection its
    // own hostname so every route (including media) has the same owner.
    try {
      return await env.COLLECTIONS.getByName(url.hostname).fetch(request);
    } catch {
      // Initialization can fail before Collection.fetch runs, for example
      // between deploying the Worker and uploading the first enrollment.
      return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
    }
  },
} satisfies ExportedHandler<Env>;

async function body(request: Request, limit: number) {
  requireThat(request.body);
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    requireThat(size <= limit, 413);
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export class Collection extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private readers = { changes: new Readers(), media: new Readers() };
  private access!: Access;
  private blobs!: Blobs;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const host = ctx.id.name;
      requireThat(host, 503);
      this.blobs = new Blobs(env.BLOBS, host);
      if (
        !this.sql
          .exec("SELECT name FROM sqlite_master WHERE type='table' AND name='service'")
          .toArray().length
      ) {
        const seed = await env.BLOBS.get(host + "/enrollment.json");
        requireThat(seed && seed.size < 65536, 503);
        const enrollment = await seed.json<Enrollment>();
        ctx.storage.transactionSync(() => {
          Access.install(this.sql, enrollment, host);
          install(this.sql);
        });
      }
      const registry = this.sql.exec("SELECT host,generation FROM service").one();
      requireThat(registry.host === host, 503);
      this.access = new Access(this.sql, String(registry.generation));
    });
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
    const path = url.pathname;
    const post = request.method === "POST";
    if (path === "/v1/changes" || path === "/v1/media") {
      requireThat(post, 405);
      return this.exchange(request, path === "/v1/media" ? "media" : "changes");
    }
    if (path.startsWith("/v1/objects/")) {
      requireThat(request.method === "GET", 405);
      this.access.authorize(request, "device");
      const bytes = await this.blobs.get("seed", path.slice("/v1/objects/".length));
      this.access.authorize(request, "device");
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
    this.access.authorize(request, role);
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
    const authorize = () => this.access.authorize(request, "device");
    authorize();
    const delta = request.headers.get("orbit-delta") === "1";
    const input: Exchange = JSON.parse(decode(await body(request, 8 * 1024 * 1024), delta));
    authorize();
    compatible(this.sql, stream, input);
    const readers = this.readers[stream];
    if (input.wait && !input.packets.length && head(this.sql, stream).cursor === input.cursor)
      await readers.wait(request.signal);
    const objects = await Promise.all(input.packets.map((p) => this.blobs.stage(p.body)));
    const { tip, changed } = this.ctx.storage.transactionSync(() => {
      // Access may have changed while waiting on a body, poll or bucket.
      authorize();
      return append(this.sql, stream, input, objects);
    });
    if (changed) readers.wake();
    const result = await page(this.sql, stream, input, tip, delta, this.blobs);
    authorize();
    return Response.json(result);
  }
}
