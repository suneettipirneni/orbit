import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { studySetStore } from "../../../packages/collection/src/native/study-sets.ts";
import { openWorkspacePage, fixture } from "./fixture.ts";

test(
  "a mounted study shelf receives peer edits and restores a deleted set offline",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    const server = await startRelay();
    config.url = server.url;
    const peer = connect(phone);
    const collectionId = "peer";
    const store = studySetStore(peer.db, phone, collectionId);
    cleanup.push(() => store.close());
    const { editStudySet: edit, studySets: list } = store.routes;
    const sync = () => peer.step(false, AbortSignal.timeout(5000));
    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const { engine, api, page } = await openWorkspacePage(cleanup, mac, "Study");
    page.setDefaultTimeout(6000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(api.url);
    await page.locator("#workspace-nav").getByText("Study sets", { exact: true }).click();
    await page.getByText("Keep cards together across decks").waitFor();
    const ids = peer.db.query("SELECT id FROM cards").map(([id]) => Number(id));
    const id = edit({ collectionId, action: "create", name: "Practice", ids })!;
    await sync();
    const row = (name: string) => page.locator(".set-open").filter({ hasText: name });
    await row("Practice").waitFor();
    const search = page.getByRole("searchbox", { name: "Search sets" });
    await search.fill("Pr");
    edit({ collectionId, action: "rename", id, name: "Progress" });
    await sync();
    await row("Progress").waitFor();
    assert(await search.evaluate((node) => document.activeElement === node));
    assert.equal(await search.inputValue(), "Pr");
    edit({ collectionId, action: "delete", id });
    await sync();
    await page.getByRole("button", { name: /Recently deleted/ }).click();
    await row("Progress").waitFor({ state: "detached" });
    await server.close();
    await page.getByRole("button", { name: "Restore Progress" }).click();
    await row("Progress").waitFor();
    const pending = async () => (await engine.call("orbitLocalStatus", {}))?.pending;
    assert.equal(await pending(), 1);
    await startRelay(Number(new URL(config.url).port));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    for (let i = 0; i < 60 && (await pending()); i++) await delay(100);
    assert.equal(await pending(), 0);
    await sync();
    assert.deepEqual(list().sets, [{ id, name: "Progress", count: ids.length }]);
    assert.deepEqual(errors, []);
  },
);
