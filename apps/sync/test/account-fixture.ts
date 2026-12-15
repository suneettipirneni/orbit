import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { accountServer } from "../accounts.ts";
import { credential, verifier } from "../pairing/grants.ts";
import { fixture, startRelay } from "./fixture.ts";

export async function accounts(t: TestContext) {
  const f = fixture(t);
  const path = join(f.relay, "..", "accounts.sqlite");
  const db = new DatabaseSync(path);
  f.cleanup.push(() => db.close());
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  f.cleanup.push(() => new Promise<void>((resolve) => listener.close(() => resolve())));
  const address = listener.address();
  assert(address && typeof address === "object");
  const origin = "http://localhost:" + address.port;
  const app = await accountServer(db, origin, credential());
  listener.on("request", (req, res) => app.emit("request", req, res));
  const get = (cookie = "") => fetch(origin + "/api/account", { headers: { cookie } });
  const post = (route: string, cookie: string, body: object, from = origin) =>
    fetch(origin + "/api/" + route, {
      method: "POST",
      headers: { cookie, origin: from, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  async function login(name: string, create = true) {
    const response = await post("auth/" + (create ? "sign-up" : "sign-in") + "/email", "", {
      name,
      email: name + "@example.org",
      password: "orbit test password!",
    });
    assert.equal(response.status, 200);
    const header = response.headers.get("set-cookie");
    assert(header && header.includes("HttpOnly"));
    const cookie = header.split(";")[0];
    const user = await (await get(cookie)).json();
    return { cookie, id: user.id as string };
  }
  const start = async (port = 0) => {
    const server = await startRelay(f.cleanup, f.relay, port, { accounts: path });
    f.config.url = f.owner.url = server.url;
    return server;
  };
  const access = (cookie: string, collection: string, token: string, enable = true) =>
    post("access", cookie, { collection, device: verifier(token).slice(0, 16), enable });
  return { ...f, origin, db, path, get, post, login, start, access };
}
