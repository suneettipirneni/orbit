import assert from "node:assert/strict";
import test from "node:test";
import { manage, verifier } from "../pairing/grants.ts";
import { openPage, fixture } from "./fixture.ts";
import { join } from "node:path";

test(
  "two React workspaces follow the Rust log without navigation",
  { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { startWorkspaceEngine } =
      await import("../../../packages/collection/src/native/engine.ts");
    const { listen } = await import("../../api/src/server.ts");
    const { writeFileSync, readFileSync, existsSync } = await import("node:fs");
    const { mac, phone, config, configFor, phoneConfig, owner, startRelay, cleanup } = fixture(t);
    const server = await startRelay();
    config.url = server.url;
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    cleanup.push(() => browser.close());
    const errors: string[] = [];
    async function open(folder: string) {
      writeFileSync(join(folder, "orbit-sync.json"), JSON.stringify(configFor(folder)));
      const engine = startWorkspaceEngine({
        databasePath: join(folder, "collection.anki2"),
        profile: "Replica",
      });
      const api = await listen(engine.call, false);
      cleanup.push(async () => {
        await page.close();
        engine.close();
        await engine.closed;
        await api.close();
      });
      const page = await openPage(cleanup, browser);
      page.setDefaultTimeout(6000);
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (res) => {
        if (res.status() >= 400 && res.url().endsWith("/api")) errors.push(String(res.status()));
      });
      await page.goto(api.url);
      await page.locator(".queue button[aria-label=Default]").first().waitFor();
      return { engine, page };
    }
    const a = await open(mac),
      b = await open(phone);
    const input = b.page.getByRole("searchbox", { name: "Find deck" });
    await input.focus();
    await b.page.getByLabel("Loading study activity").waitFor({ state: "hidden" });
    // Watch the entire exchange. A transient Suspense fallback could be
    // missed by an assertion that only checks the final DOM.
    const loading = await b.page.evaluateHandle(() => {
      const flashes: string[] = [];
      const selector = '[aria-label="Opening collection"],[aria-label="Loading study activity"]';
      const watcher = new MutationObserver((records) => {
        for (const record of records)
          for (const node of record.addedNodes) {
            if (node instanceof Element && (node.matches(selector) || node.querySelector(selector)))
              flashes.push(node.tagName);
          }
      });
      watcher.observe(document.body, { childList: true, subtree: true });
      return { watcher, flashes };
    });
    const start = performance.now();
    await a.engine.call("createDeck", { name: "Astrophysics" });
    await b.page.locator('.queue button[aria-label="Astrophysics"]').first().waitFor();
    console.log("Local relay to visible peer deck, ms", Math.round(performance.now() - start));
    // Observe the receiver's rendered totals, including recovery after
    // undo. Reading the database alone would miss a stale React snapshot.
    const metrics = b.page.getByRole("region", { name: "Today's collection totals" });
    const reviewed = metrics.locator("article").filter({ hasText: "Reviewed" });
    const available = metrics.locator("article").filter({ hasText: "Available" });
    await reviewed.getByText("0", { exact: true }).waitFor();
    const turn = await a.engine.call("schedulerQueue", { deckId: 1 });
    assert(turn);
    const entry = await a.engine.call("schedulerGrade", {
      deckId: 1,
      cardId: turn.cardId,
      turn: turn.turn,
      rating: 4,
      elapsedMs: 32000,
    });
    assert(entry);
    await reviewed.getByText("1", { exact: true }).waitFor();
    await available.getByText("2", { exact: true }).waitFor();
    await metrics.getByText("1 min", { exact: true }).waitFor();
    await a.engine.call("schedulerUndo", { entry });
    await reviewed.getByText("0", { exact: true }).waitFor();
    await available.getByText("3", { exact: true }).waitFor();
    // Import through the collection worker while the receiver is editing
    // its search. Fragments must leave the existing React tree in place.
    const { profile, collectionId } = await a.engine.call("transferContext", {});
    const path = join(mac, "mapped.json");
    writeFileSync(
      path,
      JSON.stringify({
        default_deck: "Comets",
        default_notetype: "Basic",
        notes: Array.from({ length: 32 }, (_, i) => ({
          fields: ["Comet " + i, "Orbital period ".repeat(1024)],
        })),
      }),
    );
    const before = await b.engine.call("orbitLocalStatus", {});
    assert(before);
    await a.engine.call("applyMappedNotes", {
      profile,
      collectionId,
      path,
      logPath: join(mac, "import.log"),
      deckId: null,
      typeId: null,
      fields: ["Front", "Back"],
    });
    await b.page.locator('.queue button[aria-label="Comets"]').first().waitFor();
    const after = await b.engine.call("orbitLocalStatus", {});
    assert(after && after.cursor > before.cursor + 1);
    assert.equal(after.conflicts, 0);
    // Both workspaces own real React sessions. A watched file should arrive
    // without a manual sync or a refresh that loses the user's search focus.
    const target = join(phone, "collection.media", "live.txt");
    writeFileSync(join(mac, "collection.media", "live.txt"), "attachment");
    const deadline = Date.now() + 6000;
    while (!existsSync(target)) {
      assert(Date.now() < deadline, "attachment did not arrive");
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert.equal(readFileSync(target, "utf8"), "attachment");
    assert(await input.evaluate((node) => node === document.activeElement));
    assert.deepEqual(
      await loading.evaluate(({ watcher, flashes }) => {
        watcher.disconnect();
        return flashes;
      }),
      [],
    );
    // A revoked device gets a local status notice. The notice and any
    // unsent edits stay scoped to that workspace.
    owner.url = server.url;
    await manage(owner, { action: "revoke", id: verifier(phoneConfig.token).slice(0, 16) });
    const notice = b.page.getByText(/Sync paused. Changes are saved here/);
    await notice.waitFor();
    assert(await input.evaluate((node) => node === document.activeElement));
    await b.page.getByRole("button", { name: "New deck", exact: true }).first().click();
    await b.page.getByPlaceholder("Deck name").fill("Saved here");
    await b.page.getByRole("button", { name: "Create deck", exact: true }).click();
    await b.page.locator('.queue button[aria-label="Saved here"]').first().waitFor();
    await b.page.getByRole("button", { name: "Retry sync" }).click();
    assert.equal((await b.engine.call("orbitLocalStatus", {}))?.pending, 1);
    assert.equal(await a.page.getByText(/Sync paused. Changes are saved here/).count(), 0);
    assert.deepEqual(errors, []);
  },
);
