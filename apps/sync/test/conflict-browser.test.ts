import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { browserActions } from "../../../packages/collection/src/native/browser/actions.ts";
import { libraryCommands } from "../../../packages/collection/src/native/library.ts";
import { imported, importDeck } from "./import-fixture.ts";
import { openPage, fixture, grade } from "./fixture.ts";

test(
  "React restores an import, note, search and grade offline and sends the decisions on reconnect",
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
    const deck = libraryCommands(a.db, mac).createDeck({ name: "Travel" });
    for (const peer of [a, b]) await peer.step(false, AbortSignal.timeout(5000));
    a.db.invoke("RemoveDecks", { dids: [deck.id] });
    const { ntid } = b.db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const note = b.db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["<b>Offline addition</b>", "Back of retained note"];
    b.db.invoke("AddNote", { note, deckId: deck.id });
    importDeck(b.db, phone, 32, 3, "Travel");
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
    const page = await openPage(cleanup, browser, { viewport: { width: 390, height: 800 } });
    page.setDefaultTimeout(6000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(api.url);
    await page.getByRole("button", { name: "Compare changes" }).click();
    const dialog = page.getByRole("dialog", { name: "Compare changes" });
    await dialog.getByText(/^Easy ·/).waitFor();
    await dialog.getByText(/^Good ·/).waitFor();
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    const batch = dialog.locator("section").filter({ hasText: "Import · 32 notes · 32 cards" });
    await batch.getByText(/Sample from this import.*Planet /s).waitFor();
    await batch.getByText(/entire import to “Default”/).waitFor();
    assert(!(await batch.innerText()).includes("Detailed answer"));
    await batch.getByRole("button", { name: "Restore retained" }).click();
    await batch.waitFor({ state: "detached" });
    const addition = dialog.locator("section").filter({ hasText: "Note from a deleted deck" });
    await addition.getByText("<b>Offline addition</b>", { exact: true }).waitFor();
    await addition.getByText(/to “Default”/).waitFor();
    await addition.getByRole("button", { name: "Restore retained" }).click();
    await addition.waitFor({ state: "detached" });
    const saved = dialog.locator("section").filter({ hasText: "Saved search" });
    await saved.getByText("Physics topics", { exact: true }).waitFor();
    await saved.getByText(/Moon/).waitFor();
    await saved.getByRole("button", { name: "Restore retained" }).click();
    await saved.waitFor({ state: "detached" });
    await dialog.getByRole("button", { name: "Restore retained" }).click();
    await dialog.getByText("All changes reviewed.").waitFor();
    const status = await engine.call("orbitLocalStatus", {});
    assert.equal(status?.pending, 4);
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
    assert.equal(imported(b.db), 32);
    assert.deepEqual(
      b.db.query(
        "SELECT did FROM cards JOIN notes ON notes.id=cards.nid WHERE flds LIKE '<b>Offline addition%'",
      ),
      [[1]],
    );
    assert.match(libraryCommands(b.db, phone).library().savedSearches[0].query, /Moon/);
    assert.deepEqual(errors, []);
  },
);
