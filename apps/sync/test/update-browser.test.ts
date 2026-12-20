import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import test from "node:test";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, fixture } from "./fixture.ts";

test(
  "a grade survives reload, server upgrade, history mismatch and storage recovery",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 35000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { mac, phone, config, connect, cleanup, startRelay } = fixture(t);
    // Protocol 2 returned a bare 426 on unknown collection versions. Swap
    // in the real upgraded relay at the same endpoint during the session.
    let attempts = 0;
    let responseCode = 426;
    const old = createServer((request, response) => {
      request.resume();
      if (request.url === "/v1/changes") {
        attempts++;
        response.writeHead(responseCode).end();
      } else response.writeHead(503).end();
    });
    old.listen(0, "127.0.0.1");
    await once(old, "listening");
    const address = old.address();
    assert(address && typeof address === "object");
    const stop = async () => {
      if (!old.listening) return;
      const done = once(old, "close");
      old.close();
      old.closeAllConnections();
      await done;
    };
    cleanup.push(stop);
    config.url = "http://127.0.0.1:" + address.port + "/v1/changes";
    const peer = connect(phone);
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Browser",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await openPage(cleanup, browser, { reducedMotion: "reduce" });
    page.setDefaultTimeout(7000);
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    const status = page
      .getByRole("status")
      .filter({ hasText: "Update the sync server to resume syncing." });
    const queued = status.filter({ hasText: "One change saved on this device." });
    await page.goto(api.url);
    await status.waitFor();
    const initial = attempts;
    await button("Start studying Default").click();
    await revealStudyAnswer(page);
    await button("Easy").click();
    await activeStudyFrame(page).getByText("Largest planet?").waitFor();
    await button("End session").click();
    await button("Back to library").click();
    await queued.waitFor();
    assert.equal(attempts, initial);
    await page.reload();
    await queued.waitFor();
    const local = await engine.call("orbitLocalStatus", {});
    assert.equal(local?.updateRequired, "server");
    assert.equal(local?.pending, 1);
    assert.equal(local?.lastSync, 0);
    // A server upgrade followed by a stale restore needs a different
    // action. Retry must keep the queued grade and replace the old notice.
    responseCode = 412;
    await button("Retry sync").click();
    const mismatch = page.getByRole("status").filter({ hasText: "The server history differs" });
    await mismatch.filter({ hasText: "One change saved on this device." }).waitFor();
    const paused = await engine.call("orbitLocalStatus", {});
    assert.equal(paused?.historyMismatch, true);
    assert.equal(paused?.updateRequired, undefined);
    assert.equal(paused?.lastSync, 0);
    // Changing the reason for the pause must replace the previous
    // instructions without hiding the grade or claiming sync succeeded.
    responseCode = 507;
    await button("Retry sync").click();
    const storage = page.getByRole("status").filter({ hasText: "server is out of storage" });
    await storage.filter({ hasText: "One change saved on this device." }).waitFor();
    const full = await engine.call("orbitLocalStatus", {});
    assert.equal(full?.serverStorageFull, true);
    assert.equal(full?.historyMismatch, undefined);
    assert.equal(full?.lastSync, 0);
    await stop();
    await startRelay(address.port);
    await button("Retry sync").click();
    await storage.waitFor({ state: "detached" });
    assert.equal((await engine.call("orbitLocalStatus", {}))?.serverStorageFull, undefined);
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 0);
    await peer.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  },
);
