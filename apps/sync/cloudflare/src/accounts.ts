import { DurableObject } from "cloudflare:workers";
import { initialize, registry } from "../../accounts/approvals.ts";
import { createAuth, handleAccount } from "../../accounts/handler.ts";
import schema from "../dist/auth.json";
import { dialect, store } from "./sqlite";
import { body, requireThat } from "./common";
import type { Env } from "./index";

// An origin has one identity directory. Each collection lives in a separate
// object. This directory sees grant hashes, never device secrets or cards.
export class Accounts extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private db = store(this.sql);
  private auth?: ReturnType<typeof createAuth>;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.transactionSync(() => {
      if (
        !this.sql.exec("SELECT 1 FROM sqlite_master WHERE name='orbit_collection'").toArray().length
      ) {
        for (const statement of schema) this.sql.exec(statement);
        initialize(this.db);
        // Persist one independent signing key per origin across cold starts.
        this.sql.exec("CREATE TABLE signing(secret TEXT NOT NULL)");
        this.sql.exec(
          "INSERT INTO signing VALUES(?)",
          Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex"),
        );
      }
    });
  }

  // Called only by a collection loaded from the operator's private R2
  // enrollment. Public registration or knowledge of an ID conveys no access.
  bind(id: string, userId: string, name: string) {
    this.sql.exec(
      "INSERT INTO orbit_collection(id,userId,registry,name) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING",
      id,
      userId,
      id,
      name,
    );
    requireThat(
      this.sql.exec("SELECT userId FROM orbit_collection WHERE id=?", id).one().userId === userId,
      403,
    );
  }

  approved(id: string, hash: string) {
    return !!this.sql
      .exec("SELECT 1 FROM orbit_active WHERE id=? AND grantHash=?", id, hash)
      .toArray().length;
  }

  async fetch(request: Request) {
    const url = new URL(request.url);
    requireThat(url.hostname === this.ctx.id.name, 403);
    this.auth ??= createAuth(
      { dialect: dialect(this.sql), type: "sqlite", transaction: false },
      new URL(url.origin),
      String(this.sql.exec("SELECT secret FROM signing").one().secret),
    );
    const devices = registry(this.db, ({ id }) =>
      this.env.COLLECTIONS.getByName(url.hostname + "/c/" + id).grants(),
    );
    const response = await handleAccount(this.auth, this.db, devices, url, {
      method: request.method,
      path: url.pathname,
      headers: request.headers,
      ip: request.headers.get("cf-connecting-ip") ?? "127.0.0.1",
      body: () => body(request, 65536),
    });
    response.headers.set("cache-control", "no-store");
    return response;
  }
}
