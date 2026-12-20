import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { openPage, fixture, grade } from "./fixture.ts";

test(
  "React keeps the latest rename while reconciling a losing offline grade",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 30000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
    const server = await startRelay();
    config.url = server.url;
    const online = connect(phone);
    online.db.invoke("RenameDeck", { deckId: 1, newName: "Earlier title" });
    grade(online.db, "good", 32000);
    await online.step(false, AbortSignal.timeout(5000));
    await server.close();

    // The offline device hasn't seen the accepted rename. Reopen it while
    // still offline so the visible state must come from its durable overlay.
    const offline = connect(mac);
    offline.db.invoke("RenameDeck", { deckId: 1, newName: "Local title" });
    grade(offline.db, "easy");
    offline.db.close();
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
    const page = await openPage(cleanup, browser);
    page.setDefaultTimeout(6000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(api.url);
    const title = (name: string) =>
      page.locator(".queue").getByRole("button", { name, exact: true }).first();
    await title("Local title").waitFor();
    const totals = page.getByRole("region", { name: "Today's collection totals" });
    const reviewed = totals.locator("article").filter({ hasText: "Reviewed" });
    await reviewed.getByText("1", { exact: true }).waitFor();
    assert.equal(await totals.getByText("1 min", { exact: true }).count(), 0);
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 2);
    const search = page.getByRole("searchbox", { name: "Find deck" });
    await search.focus();
    await startRelay(Number(new URL(config.url).port));
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await totals.getByText("1 min", { exact: true }).waitFor();
    await title("Local title").waitFor();
    await page.getByRole("button", { name: "Compare changes" }).waitFor();
    assert(await search.evaluate((node) => document.activeElement === node));
    await reviewed.getByText("1", { exact: true }).waitFor();
    const changes = await online.exchange(AbortSignal.timeout(5000));
    assert.deepEqual(
      changes.changes.map((c) => c.verdict),
      ["rebased", "conflict"],
    );
    await online.step(false, AbortSignal.timeout(5000));
    assert.deepEqual(online.db.query("SELECT ease FROM revlog"), [[3]]);
    assert.deepEqual(online.db.query("SELECT name FROM decks WHERE id=1"), [["Local title"]]);
    // Artwork travels separately from the deck name and today's counts.
    // Updating only that entry must refresh the mounted library in place.
    const library = libraryCommands(online.db, phone);
    await search.fill("Local");
    library.setDeckCover({
      deckId: 1,
      art: { tone: "midnight", scene: "waves", symbol: "physics", lettering: "serif" },
    });
    await online.step(false, AbortSignal.timeout(5000));
    const cover = page.locator(
      '.queue [data-cover="midnight"][data-scene="waves"][data-symbol="physics"]',
    );
    await cover.first().waitFor();
    assert.equal(await search.inputValue(), "Local");
    assert(await search.evaluate((node) => document.activeElement === node));
    library.setDeckCover({ deckId: 1, art: null });
    await online.step(false, AbortSignal.timeout(5000));
    await cover.first().waitFor({ state: "detached" });
    await title("Local title").waitFor();
    assert.deepEqual(errors, []);
  },
);
