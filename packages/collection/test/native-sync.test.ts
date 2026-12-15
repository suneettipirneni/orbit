import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { openCollection } from "@orbit/anki-core";
import { createSyncController } from "../src/native/sync/index.ts";

async function until(check: () => boolean) {
  const end = Date.now() + 5000;
  while (!check()) {
    if (Date.now() > end) throw Error("Timed out waiting for sync");
    await delay(10);
  }
}

test(
  "sign-in, checked sync settings, cancellable transfers and a backup before a full download use the same Node collection",
  { timeout: 20000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "orbit-sync-service-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const remote = join(dir, "remote.anki2");
    {
      using col = openCollection(remote, { create: true });
      const { ntid } = col.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
      const note = col.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = ["Remote question", "Remote answer"];
      col.invoke("AddNote", { note, deckId: "1" });
    }
    const bytes = readFileSync(remote);
    let hold = true,
      signIns = 0,
      metas = 0,
      downloads = 0,
      pendingMetas = false,
      rejectLogin = false;
    let remoteMod = 1,
      remoteSchema = 1,
      finishes = 0,
      mediaStarts = 0;
    let remoteEmpty = false;
    let uploaded = Buffer.alloc(0);
    const requests: string[] = [];
    const server = createServer((req, res) => {
      if (req.url === "/sync/upload") {
        const chunks: Buffer[] = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => {
          uploaded = zstdDecompressSync(Buffer.concat(chunks));
          res
            .writeHead(200, { "anki-original-size": "2" })
            .end(zstdCompressSync(Buffer.from("OK")));
        });
        return;
      }
      req.resume();
      requests.push(req.url ?? "");
      let value: unknown;
      if (req.url === "/sync/hostKey") {
        signIns++;
        if (hold) return;
        if (rejectLogin) {
          res.writeHead(403).end();
          return;
        }
        value = { key: "fixture-session-key" };
      } else if (req.url === "/sync/meta") {
        metas++;
        if (pendingMetas) return;
        value = {
          mod: remoteMod,
          scm: remoteSchema,
          usn: 0,
          ts: Math.floor(Date.now() / 1000),
          msg: "",
          cont: true,
          hostNum: 0,
          empty: remoteEmpty,
          media_usn: 0,
        };
      } else if (req.url === "/sync/download") {
        downloads++;
        value = bytes;
      } else if (req.url === "/msync/begin") {
        mediaStarts++;
        return;
      } else if (req.url === "/sync/start") {
        value = { cards: [], notes: [], decks: [] };
      } else if (req.url === "/sync/applyChanges") {
        value = { models: [], decks: [[], []], tags: [] };
      } else if (req.url === "/sync/chunk") {
        value = { done: true };
      } else if (req.url === "/sync/sanityCheck2") {
        value = { status: "ok" };
      } else if (req.url === "/sync/finish") {
        finishes++;
        value = remoteMod = Date.now();
      } else if (
        req.url === "/sync/abort" ||
        req.url === "/sync/applyChunk" ||
        req.url === "/sync/applyGraves"
      ) {
        value = null;
      } else {
        res.writeHead(404).end();
        return;
      }
      const body = Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value));
      res
        .writeHead(200, {
          "anki-original-size": body.length,
          "content-type": "application/octet-stream",
        })
        .end(zstdCompressSync(body));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    assert(address && typeof address === "object");
    const path = join(dir, "Test", "collection.anki2");
    const core = openCollection(path, { create: true, allowSnapshotReaders: true, language: "en" });
    const events: string[] = [];
    const ctl = createSyncController(core, "Test", (e) => events.push(e));
    const routes = ctl.routes;
    t.after(async () => {
      await ctl.shutdown();
      core.close();
    });
    const info = routes.syncOverview();
    assert.equal(info.mode, "local");
    assert.throws(ctl.start, /Sign in/);
    const settings = {
      automatic: false,
      mediaEnabled: false,
      periodicMinutes: 15,
      timeoutSeconds: 30,
      endpoint: "http://127.0.0.1:" + address.port + "/",
    };
    routes.saveSyncSettings({
      profile: "Test",
      version: info.settingsVersion,
      settings,
      fullSync: false,
    });
    assert.throws(
      () => routes.disconnectSyncAccount({ profile: "Test", version: info.settingsVersion }),
      /changed/,
    );
    const input = {
      profile: "Test",
      version: routes.syncOverview().settingsVersion,
      ticket: "ticket-a",
      username: "tester",
      password: "fixture-password",
    };
    const pending = routes.signInToSync(input);
    await until(() => signIns === 1);
    assert.equal(routes.cancelSyncSignIn({ ticket: "old" }), false);
    assert.equal(routes.cancelSyncSignIn({ ticket: input.ticket }), true);
    assert.equal(await pending, "cancelled");
    assert.equal(routes.syncOverview().signedIn, false);
    hold = false;
    rejectLogin = true;
    await assert.rejects(routes.signInToSync(input), /incorrect/);
    rejectLogin = false;
    assert.equal(await routes.signInToSync(input), "signedIn");
    assert.equal(routes.syncOverview().mode, "anki");
    await until(() => !!routes.workspacePrompt()?.fullSync);
    assert.equal(metas, 1);
    const creds = readFileSync(join(dir, "Test", ".orbit-sync.json"), "utf8");
    assert(!creds.includes("fixture-password"));
    assert.equal(statSync(join(dir, "Test", ".orbit-sync.json")).mode & 0o777, 0o600);
    assert(!JSON.stringify(routes.syncOverview()).includes("fixture-session-key"));
    const first = routes.workspacePrompt()!;
    assert.deepEqual(first.fullSync?.directions, ["download"]);
    await assert.rejects(
      routes.answerWorkspacePrompt({ ticket: first.ticket, accepted: true, direction: "upload" }),
      /direction/,
    );
    core.query("UPDATE col SET mod=?", [Date.now()]);
    await routes.answerWorkspacePrompt({
      ticket: first.ticket,
      accepted: true,
      direction: "download",
    });
    assert.equal(routes.workspacePrompt()?.title, "Sync changed");
    assert.equal(downloads, 0);
    ctl.start();
    ctl.start();
    await until(() => !ctl.busy);
    assert(routes.workspacePrompt()?.fullSync, JSON.stringify(routes.workspacePrompt()));
    await routes.answerWorkspacePrompt({
      ticket: routes.workspacePrompt()!.ticket,
      accepted: true,
      direction: "download",
    });
    assert.equal(downloads, 1);
    assert(events.includes("reopenAfterFullSync"));
    assert.deepEqual(core.query("SELECT sfld FROM notes"), [["Remote question"]]);
    assert(readdirSync(join(dir, "Test", "backups")).some((name) => name.endsWith(".colpkg")));
    {
      using snap = new DatabaseSync(path, { readOnly: true });
      assert(snap.prepare("SELECT * FROM notes").get());
    }

    remoteMod = Number(core.query("SELECT mod FROM col")[0][0]);
    ctl.start();
    await until(() => !ctl.busy && !routes.syncActivity().collectionActive);
    assert.equal(routes.workspacePrompt(), null);
    assert.equal((await routes.checkSyncStatus()).status, "Up to date");
    remoteSchema = Number(core.query("SELECT scm FROM col")[0][0]);
    const noteId = core.query("SELECT id FROM notes")[0][0];
    const note = core.invoke<{ fields: string[] }>("GetNote", { nid: noteId });
    note.fields[0] = "Edited after download";
    core.invoke("UpdateNotes", { notes: [note] });
    core.query("UPDATE col SET mod=mod+2");
    ctl.start();
    await until(() => !ctl.busy && !routes.syncActivity().collectionActive);
    assert.equal(routes.workspacePrompt(), null, JSON.stringify(routes.workspacePrompt()));
    assert.equal(finishes, 1, requests.join(", "));
    assert(requests.includes("/sync/applyChunk"));
    assert.equal(core.query("SELECT ls=mod FROM col")[0][0], 1);
    remoteEmpty = true;
    remoteSchema = 1;
    remoteMod = 1;
    ctl.start();
    await until(() => !!routes.workspacePrompt()?.fullSync);
    assert.deepEqual(routes.workspacePrompt()?.fullSync?.directions, ["upload"]);
    await routes.answerWorkspacePrompt({
      ticket: routes.workspacePrompt()!.ticket,
      accepted: true,
      direction: "upload",
    });
    assert.equal(uploaded.subarray(0, 15).toString("utf8"), "SQLite format 3");
    assert.equal(routes.workspacePrompt(), null);
    pendingMetas = true;
    ctl.start();
    await until(() => !!routes.workspacePrompt()?.transfer);
    await routes.answerWorkspacePrompt({
      ticket: routes.workspacePrompt()!.ticket,
      accepted: true,
    });
    await until(() => !ctl.busy && !routes.syncActivity().collectionActive);
    assert.equal(routes.workspacePrompt(), null);
    routes.saveSyncSettings({
      profile: "Test",
      version: routes.syncOverview().settingsVersion,
      settings: { ...settings, mediaEnabled: true },
      fullSync: false,
    });
    ctl.startMedia();
    await until(() => mediaStarts === 1 && !!routes.syncActivity().mediaTicket);
    assert.throws(() => routes.stopMediaSync({ ticket: "stale" }), /ended/);
    routes.stopMediaSync({ ticket: routes.syncActivity().mediaTicket! });
    await until(() => !routes.syncActivity().mediaActive);
    assert(routes.syncActivity().mediaLog.some((e) => e.message.includes("stopped")));
    routes.disconnectSyncAccount({
      profile: "Test",
      version: routes.syncOverview().settingsVersion,
    });
    assert.equal(routes.syncOverview().signedIn, false);
    assert.equal(routes.syncOverview().mode, "local");
    assert.throws(ctl.start, /Sign in/);
  },
);
