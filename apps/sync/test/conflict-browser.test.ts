import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { browserActions } from "../../../packages/collection/src/native/browser/actions.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { fixture, grade } from "./fixture.ts";

test(
  "the React comparison works offline and sends the chosen grade on reconnect",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { mac, phone, config, connect, cleanup, startRelay } = fixture(t);
    const server = await startRelay();
    config.url = server.url;
    const a = connect(mac),
      b = connect(phone);
    const save = { action: "save", name: "Physics topics", scope: "all" } as const;
    browserActions(a.db).changeSavedSearch({ ...save, query: "Jupiter" });
    browserActions(b.db).changeSavedSearch({ ...save, query: "Moon" });
    grade(a.db, "easy");
    grade(b.db, "good");
    for (const peer of [a, b, a]) await peer.step(false, AbortSignal.timeout(5000));
    await server.close();
    a.db.close();

    writeFileSync(join(mac, "orbit-sync.json"), JSON.stringify(config));
    const engine = startWorkspaceEngine({
      databasePath: join(mac, "collection.anki2"),
      profile: "Replica",
    });
    const api = await listen(engine.call, false);
    cleanup.push(async () => {
      engine.close();
      await engine.closed;
      await api.close();
    });
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(6000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(api.url);
    await page.getByRole("button", { name: "Compare changes" }).click();
    const dialog = page.getByRole("dialog", { name: "Compare changes" });
    await dialog.getByText(/^Easy ·/).waitFor();
    await dialog.getByText(/^Good ·/).waitFor();
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    const saved = dialog.locator("section").filter({ hasText: "Saved search" });
    await saved.getByText("Physics topics", { exact: true }).waitFor();
    await saved.getByText(/Moon/).waitFor();
    await saved.getByRole("button", { name: "Restore retained" }).click();
    await saved.waitFor({ state: "detached" });
    await dialog.getByRole("button", { name: "Restore retained" }).click();
    await dialog.getByText("All changes reviewed.").waitFor();
    const status = await engine.call("orbitLocalStatus", {});
    assert.equal(status?.pending, 2);
    assert.equal(status?.conflicts, 0);
    await startRelay(Number(new URL(server.url).port));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const deadline = Date.now() + 6000;
    while ((await engine.call("orbitLocalStatus", {}))?.pending) {
      assert(Date.now() < deadline, "decision did not upload");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    await b.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(b.db.query("SELECT ease FROM revlog"), [[3]]);
    assert.equal(b.status().conflicts, 0);
    assert.match(libraryCommands(b.db, phone).library().savedSearches[0].query, /Moon/);
    assert.deepEqual(errors, []);
  },
);
