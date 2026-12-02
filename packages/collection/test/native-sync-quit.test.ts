import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { zstdCompressSync } from "node:zlib";
import { openCollection } from "@orbit/anki-core";
import { createSyncController } from "../src/native/sync/index.ts";

function reply(res: ServerResponse, value: unknown) {
  const body = Buffer.from(JSON.stringify(value));
  res
    .writeHead(200, {
      "anki-original-size": body.length,
      "content-type": "application/octet-stream",
    })
    .end(zstdCompressSync(body));
}

for (const stop of [false, true]) {
  test(
    "quitting " + (stop ? "can stop an existing" : "waits for an automatic") + " media upload",
    { timeout: 9000 },
    async (t) => {
      const dir = mkdtempSync(join(tmpdir(), "orbit-sync-quit-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const core = openCollection(join(dir, "collection.anki2"), { create: true, language: "en" });
      const mod = Number(core.query("SELECT mod FROM col")[0][0]);
      let upload: ServerResponse | undefined,
        completed = false;
      const server = createServer((req, res) => {
        req.resume();
        switch (req.url) {
          case "/sync/meta":
            reply(res, {
              mod,
              scm: 1,
              usn: 0,
              ts: Math.floor(Date.now() / 1000),
              msg: "",
              cont: true,
              hostNum: 0,
              empty: true,
              media_usn: 0,
            });
            break;
          case "/msync/begin":
            reply(res, { data: { sk: "fixture", usn: 0 } });
            break;
          case "/msync/uploadChanges":
            upload = res;
            break;
          case "/msync/mediaSanity":
            completed = true;
            reply(res, { data: "OK" });
            break;
          default:
            res.writeHead(404).end();
        }
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      t.after(() => {
        server.closeAllConnections();
        server.close();
      });
      const addr = server.address();
      assert(addr && typeof addr === "object");
      writeFileSync(
        join(dir, ".orbit-sync.json"),
        JSON.stringify({
          automatic: !stop,
          mediaEnabled: true,
          periodicMinutes: 0,
          timeoutSeconds: 30,
          endpoint: "http://127.0.0.1:" + addr.port + "/",
          currentEndpoint: "",
          account: "tester",
          hkey: "fixture",
        }),
      );
      writeFileSync(join(core.mediaDirectory, "pending.txt"), "pending");
      const ctl = createSyncController(core, "Test", () => {});
      t.after(async () => {
        await ctl.shutdown();
        core.close();
      });
      if (stop) ctl.startMedia();
      const quit = ctl.prepareQuit();
      assert.equal(quit, ctl.prepareQuit());
      const end = Date.now() + 4500;
      while (!ctl.routes.workspacePrompt()?.transfer || !upload) {
        if (Date.now() > end)
          assert.fail("Expected the media progress prompt while awaiting upload");
        await delay(20);
      }
      const prompt = ctl.routes.workspacePrompt()!;
      assert.equal(prompt.title, "Syncing media before quitting");
      assert.equal(prompt.action, "Stop sync and quit");
      assert.equal(prompt.transfer?.phase, "media");
      if (stop) await ctl.routes.answerWorkspacePrompt({ ticket: prompt.ticket, accepted: true });
      else reply(upload, { data: [1, 1] });
      await quit;
      assert.equal(ctl.routes.workspacePrompt(), null);
      assert.equal(completed, !stop);
    },
  );
}
