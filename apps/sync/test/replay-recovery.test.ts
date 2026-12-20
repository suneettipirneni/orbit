import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { chromium } from "playwright-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { openPage, fixture, startRelay } from "./fixture.ts";

// Damage one byte in a stopped, disposable server. Keep the IDs intact.
// The history checkpoint still matches, but the receiving device cannot
// authenticate this payload. Only the original encrypted bytes can fix it.
function replaceSecond(directory: string, body: string) {
  using db = new DatabaseSync(join(directory, "stream.sqlite"));
  assert.equal(db.prepare("UPDATE changes SET body=? WHERE cursor=2").run(body).changes, 1);
}

test(
  "React keeps a verified rename visible through a failed packet, offline review and repair",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 40000 },
  async (t) => {
    const { mac, phone, config, connect, relay, cleanup } = fixture(t);
    const original = await startRelay(cleanup, relay);
    config.url = original.url;
    const port = Number(new URL(config.url).port);
    const peer = connect(phone);
    for (const name of ["First", "Second", "Third"])
      peer.db.invoke("RenameDeck", { deckId: 1, newName: name });
    const packets = peer.pending().packets;
    assert.equal(packets.length, 3);
    assert.equal((await peer.step(false, AbortSignal.timeout(5000))).cursor, 3);
    await original.close();
    const body = packets[1].body;
    replaceSecond(relay, body.slice(0, -1) + (body.endsWith("0") ? "1" : "0"));
    const damaged = await startRelay(cleanup, relay, port);
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Recovery",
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
    let attempts = 0;
    page.on("request", (req) => {
      if (req.url().endsWith("/api") && req.postDataJSON().command === "orbitSyncStep") attempts++;
    });
    const warning = page
      .getByRole("status")
      .filter({ hasText: "couldn’t verify encrypted change 2" });
    const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
    await page.goto(api.url);
    await warning.waitFor();
    const state = await engine.call("orbitLocalStatus", {});
    assert.equal(state?.cursor, 1);
    assert.equal(state?.invalidPacket, 2);
    assert.equal(state?.lastSync, 0);
    const initial = attempts;
    await button("Start studying First").click();
    await revealStudyAnswer(page);
    await button("Easy").click();
    await activeStudyFrame(page).getByText("Largest planet?").waitFor();
    await button("End session").click();
    await button("Back to library").click();
    const queued = warning.filter({ hasText: "One change saved on this device." });
    await queued.waitFor();
    assert.equal(attempts, initial);

    // A reload starts a fresh session. The server accepts the grade
    // at 4 but the device cannot yet consume its own echo after 2.
    await page.reload();
    await queued.waitFor();
    const retry = await engine.call("orbitLocalStatus", {});
    assert.equal(retry?.cursor, 1);
    assert.equal(retry?.pending, 1);
    await damaged.close();
    {
      using db = new DatabaseSync(join(relay, "stream.sqlite"), { readOnly: true });
      assert.equal(db.prepare("SELECT count(*) AS n FROM changes").get()?.n, 4);
    }
    replaceSecond(relay, body);
    await startRelay(cleanup, relay, port);
    await button("Retry sync").click();
    await warning.waitFor({ state: "detached" });
    await button("Start studying Third").waitFor();
    const final = await engine.call("orbitLocalStatus", {});
    assert.equal(final?.invalidPacket, undefined);
    assert.equal(final?.cursor, 4);
    assert.equal(final?.pending, 0);
    await peer.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  },
);
