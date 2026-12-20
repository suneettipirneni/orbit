import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { Page } from "playwright-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { listen } from "../../api/src/server.ts";
import { activeStudyFrame, revealStudyAnswer } from "./active-study-frame.ts";
import { openPage, fixture } from "./fixture.ts";

const options = { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 };
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).first();

// Deliver the request to the real worker. Only after it responds with
// success do we break the connection back to the editor. A request
// aborted before the worker saw it would exercise a different failure.
async function loseReply(page: Page, command: "saveNote" | "organizeDeck" | "gradeStudyCard") {
  const receipt = command === "gradeStudyCard" ? "studyGradeResult" : command + "Result";
  const calls: string[] = [];
  await page.route("**/api", async (route) => {
    const name = route.request().postDataJSON().command;
    if (name === command || name === receipt) calls.push(name);
    if (name !== command) return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    // The React review mutation already wakes the writer on settlement.
    assert.equal(
      response.headers()["orbit-sync-activity"],
      command === "gradeStudyCard" ? "peers" : "1",
    );
    await route.abort("connectionreset");
  });
  return calls;
}

async function tabs(t: TestContext) {
  const { chromium } = await import("playwright-core");
  const { mac, phone, connect, config, startRelay, cleanup } = fixture(t);
  const server = await startRelay();
  config.url = server.url;
  await server.close();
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
  const context = await browser.newContext({
    reducedMotion: "reduce",
    viewport: { width: 1500, height: 950 },
  });
  context.setDefaultTimeout(7000);
  const errors: string[] = [];
  async function open() {
    const page = await openPage(cleanup, context);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(api.url);
    await button(page, "Start studying Default").waitFor();
    return page;
  }
  const reader = await open();
  const writer = await open();
  const peer = connect(phone);
  return {
    reader,
    writer,
    engine,
    errors,
    peer,
    async reconnect() {
      await startRelay(Number(new URL(config.url).port));
      await reader.evaluate(() => window.dispatchEvent(new Event("online")));
      const deadline = Date.now() + 6000;
      while ((await engine.call("orbitLocalStatus", {}))?.pending) {
        assert(Date.now() < deadline, "web outbox did not drain");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await peer.step(false, AbortSignal.timeout(5000));
    },
  };
}

test(
  "a local deck commit reaches the other tab before reconnect without a focus event",
  options,
  async (t) => {
    const { reader, writer, engine, errors, peer, reconnect } = await tabs(t);
    const search = reader.getByRole("searchbox", { name: "Find deck" });
    await search.fill("Orbit");
    await writer.bringToFront();
    await button(writer, "New deck").click();
    // Wait for the dialog to take focus after switching tabs. Type
    // directly into that field with keydown/input/keyup events. Inserting
    // a string through the page keyboard skips the key events, so a DOM
    // value alone cannot tell us the dialog processed ordinary typing.
    const name = writer.getByRole("textbox", { name: "Deck name" });
    await writer.locator("#new-deck-name:focus").waitFor();
    await name.pressSequentially("Orbital mechanics");
    assert.equal(await name.inputValue(), "Orbital mechanics");
    await button(writer, "Create deck").click();
    const selector = '.queue button[aria-label="Orbital mechanics"]';
    await writer.locator(selector).first().waitFor();
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 1);
    await reader.locator(selector).first().waitFor();
    assert.equal(await search.inputValue(), "Orbit");
    await reconnect();
    assert.deepEqual(peer.db.query("SELECT name FROM decks WHERE name='Orbital mechanics'"), [
      ["Orbital mechanics"],
    ]);
    assert.deepEqual(errors, []);
  },
);

test(
  "an offline edit in a second tab retires the revealed turn before grading",
  options,
  async (t) => {
    const { reader, writer, engine, errors, peer, reconnect } = await tabs(t);
    await button(reader, "Start studying Default").click();
    await revealStudyAnswer(reader);
    const frame = activeStudyFrame(reader);
    const face = frame.getByText("The Sun", { exact: true });
    await face.waitFor();
    await button(reader, "Easy").waitFor();
    await writer.bringToFront();
    await button(writer, "Card browser").click();
    // The background card should reach both libraries without disturbing
    // an answer on another card or asking the scheduler for a fresh turn.
    const reads: string[] = [];
    reader.on("request", (req) => {
      if (req.url().endsWith("/api")) reads.push(req.postDataJSON().command);
    });
    await button(writer, "Largest planet?").click();
    await button(writer, "Edit note").click();
    await writer
      .locator('[contenteditable="true"]')
      .filter({ hasText: "Jupiter" })
      .first()
      .fill("Jupiter, a gas giant");
    const refreshed = reader.waitForResponse(
      (r) => r.url().endsWith("/api") && r.request().postDataJSON().command === "library",
    );
    await button(writer, "Save changes").click();
    await refreshed;
    await button(writer, "Save changes").waitFor({ state: "hidden" });
    assert(!reads.includes("studyQueue"), JSON.stringify(reads));
    assert(await face.isVisible());
    assert(await button(reader, "Easy").isEnabled());
    await button(writer, "Closest star to Earth?").click();
    await button(writer, "Edit note").click();
    await writer
      .locator('[contenteditable="true"]')
      .filter({ hasText: "The Sun" })
      .first()
      .fill("Our Sun");
    const saves = await loseReply(writer, "saveNote");
    await button(writer, "Save changes").click();
    await button(writer, "Save changes").waitFor({ state: "hidden" });
    // The button also disappears while its label reads "Saving…".
    // Wait for the other tab to observe recovery before counting calls.
    await button(reader, "Show updated card").waitFor();
    assert.deepEqual(saves, ["saveNote", "saveNoteResult"]);
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 2);
    assert(await face.isVisible());
    assert.equal(await button(reader, "Easy").count(), 0);
    await reader.keyboard.press("4");
    assert.equal((await engine.call("library", {})).reviewed, 0);
    await button(reader, "Show updated card").click();
    await revealStudyAnswer(reader);
    await frame.getByText("Our Sun", { exact: true }).waitFor();
    const gradeRefresh = writer.waitForResponse(
      (r) => r.url().endsWith("/api") && r.request().postDataJSON().command === "library",
    );
    await button(reader, "Easy").click();
    await frame.getByText("Largest planet?", { exact: true }).waitFor();
    assert.equal((await (await gradeRefresh).json()).reviewed, 1);
    await reconnect();
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    assert.equal(peer.db.query("SELECT id FROM notes WHERE flds LIKE '%Our Sun%'").length, 1);
    assert.deepEqual(errors, []);
  },
);

test("only the request making a local change can notify other tabs", async (t) => {
  const { mac, config, cleanup } = fixture(t);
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
  const url = new URL(api.url);
  async function send(command: string, input: object, status = 200) {
    const response = await fetch(new URL("/api", url), {
      method: "POST",
      headers: { Authorization: "Bearer " + url.hash.slice(1), "Content-Type": "application/json" },
      body: JSON.stringify({ command, input }),
    });
    await response.text();
    assert.equal(response.status, status);
    return [
      response.headers.get("Orbit-Local-Commit"),
      response.headers.get("Orbit-Sync-Activity"),
    ];
  }
  // The two saves can both wake the relay during an unrelated read.
  // Each HTTP response must still carry just its own command's scope.
  const deck = { name: "Astrophysics" };
  assert.deepEqual(
    await Promise.all([
      send("createDeck", deck),
      send("library", {}),
      send("setDeckCover", {
        deckId: 1,
        art: { tone: "midnight", scene: "waves", symbol: "physics", lettering: "serif" },
      }),
      send("orbitLocalStatus", {}),
    ]),
    [
      ["review", "1"],
      [null, null],
      ["workspace", "1"],
      [null, null],
    ],
  );
  assert.deepEqual(await send("createDeck", deck, 400), [null, null]);
});

test("a recovered deck rename wakes another tab while the relay is offline", options, async (t) => {
  const { reader, writer, engine, errors } = await tabs(t);
  const calls = await loseReply(writer, "organizeDeck");
  await writer.locator("#deck-1").click();
  await button(writer, "Organize deck").click();
  await writer.getByRole("textbox", { name: "Deck name" }).fill("Planets");
  await button(writer, "Save changes").click();
  await button(writer, "Save changes").waitFor({ state: "hidden" });
  await button(reader, "Start studying Planets").waitFor();
  assert.deepEqual(calls, ["organizeDeck", "organizeDeckResult"]);
  assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 1);
  assert.deepEqual(errors, []);
});

test(
  "a saved pause survives reload, blocks both channels and resumes from either tab",
  options,
  async (t) => {
    const { reader, writer, engine, errors, peer, reconnect } = await tabs(t);
    await button(writer, "Pause sync").click();
    await button(reader, "Resume sync").waitFor();
    await button(writer, "Resume sync").waitFor();

    // A tab restored from suspension can post a step before receiving a
    // broadcast. Even a direct request cannot bypass the owner.
    assert.equal(await engine.call("orbitPause", {}), true);
    for (const step of ["orbitSyncStep", "orbitMediaStep"] as const)
      await assert.rejects(engine.call(step, { wait: false }), /Transfers paused/);
    const steps: string[] = [];
    reader.on("request", (req) => {
      if (
        req.url().endsWith("/api") &&
        /^(orbitSyncStep|orbitMediaStep)$/.test(req.postDataJSON().command)
      )
        steps.push(req.postDataJSON().command);
    });
    await reader.reload();
    await button(reader, "Resume sync").waitFor();
    await button(reader, "Start studying Default").click();
    await revealStudyAnswer(reader);
    await button(reader, "Easy").click();
    await activeStudyFrame(reader).getByText("Largest planet?", { exact: true }).waitFor();
    await button(reader, "End session").click();
    await button(reader, "Back to library").click();
    assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 1);
    assert.deepEqual(steps, []);
    await button(reader, "Resume sync").click();
    await button(writer, "Pause sync").waitFor();
    await reconnect();
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    assert.deepEqual(errors, []);
  },
);

test(
  "a warm browser reuses its catalog until another tab changes the collection",
  options,
  async (t) => {
    const { reader, writer, errors } = await tabs(t);
    let reads = 0;
    // Keep the first read in flight across a round trip. This catches
    // duplicate reads even when a tiny collection would load in one frame.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const started = reader.waitForRequest(
      (req) => req.url().endsWith("/api") && req.postDataJSON().command === "browserSidebarCatalog",
    );
    await reader.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "browserSidebarCatalog") {
        reads++;
        await gate;
      }
      await route.continue();
    });
    const branch = (name: string) => reader.getByRole("treeitem", { name, exact: true });
    await reader.bringToFront();
    await button(reader, "Card browser").click();
    await started;
    await button(reader, "Deck library").click();
    await button(reader, "Start studying Default").waitFor();
    for (let visit = 0; visit < 2; visit++) {
      await button(reader, "Card browser").click();
      await branch("Note types").click();
      release();
      // Wait for a type from the collection. The static "All note types"
      // choice alone would pass even while the catalog was still empty.
      await branch("Basic").waitFor();
      assert.equal(reads, 1);
      if (!visit) await button(reader, "Deck library").click();
    }
    await branch("Tags").click();
    await writer.bringToFront();
    await button(writer, "Card browser").click();
    await button(writer, "Largest planet?").click();
    await button(writer, "Edit note").click();
    const tags = writer.getByRole("textbox", { name: "Tags", exact: true });
    // Focus the input as a user would so a late editor mount cannot take
    // focus. Commit the tag in one input event and wait for its chip.
    await tags.click();
    await tags.fill("planets ");
    await button(writer, "Remove tag planets").waitFor();
    await button(writer, "Save changes").click();
    await branch("planets").waitFor();
    assert.equal(reads, 2);
    assert.deepEqual(errors, []);
  },
);

test(
  "the summary clears when another tab confirms a grade with no card changes",
  options,
  async (t) => {
    const { reader, writer, peer, errors, reconnect } = await tabs(t);
    // Keep the grading tab offline even after the relay comes back.
    // Both tabs can still read their shared collection. Only the library
    // tab can upload, so its echo must reach the already open summary.
    await writer.route("**/api", async (route) => {
      if (route.request().postDataJSON().command === "orbitSyncStep")
        return route.fulfill({ status: 503, json: { error: "Offline" } });
      return route.continue();
    });
    await button(writer, "Start studying Default").click();
    await revealStudyAnswer(writer);
    await button(writer, "Easy").click();
    await activeStudyFrame(writer).getByText("Largest planet?").waitFor();
    await button(writer, "End session").click();
    const notice = writer.getByText(/before switching devices/);
    await notice.waitFor();
    const reads: string[] = [];
    writer.on("request", (request) => {
      if (request.url().endsWith("/api")) reads.push(request.postDataJSON().command);
    });
    await reconnect();
    assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
    await notice.waitFor({ state: "detached" });
    assert(reads.includes("orbitLocalStatus"));
    assert(!reads.includes("reviewSummary"));
    assert(await button(writer, "Undo last rating").isEnabled());
    assert(await button(reader, "Start studying Default").isVisible());
    assert.deepEqual(errors, []);
  },
);

test("a recovered grade refreshes the other tab and uploads once", options, async (t) => {
  const { reader, writer, engine, peer, errors, reconnect } = await tabs(t);
  const calls = await loseReply(writer, "gradeStudyCard");
  await button(writer, "Start studying Default").click();
  await revealStudyAnswer(writer);
  // The relay is offline and the reader stays in the background. Only
  // the receipt can tell it to reread the changed review counts.
  const library = reader.waitForResponse(
    (response) =>
      response.url().endsWith("/api") && response.request().postDataJSON().command === "library",
  );
  await Promise.all([library, button(writer, "Easy").click()]);
  await activeStudyFrame(writer).getByText("Largest planet?", { exact: true }).waitFor();
  assert.deepEqual(calls, ["gradeStudyCard", "studyGradeResult"]);
  assert.equal((await engine.call("orbitLocalStatus", {}))?.pending, 1);
  await reconnect();
  assert.deepEqual(peer.db.query("SELECT ease FROM revlog"), [[4]]);
  assert.deepEqual(errors, []);
});

test(
  "clearing private history refreshes another tab without asking it to upload",
  options,
  async (t) => {
    const { reader, writer, engine, peer, errors } = await tabs(t);
    const cardIds = peer.db.query("SELECT id FROM cards LIMIT 1").map(([id]) => Number(id));
    await engine.call("changeCards", { cardIds, action: "suspend" });
    await engine.call("changeCards", { cardIds, action: "unsuspend" });
    await writer.locator("#workspace-nav").getByText("Study sets", { exact: true }).click();
    await writer.locator(".set-today").click();
    await button(writer, "Study set options").click();
    await writer.getByText("Clear history…", { exact: true }).click();
    // Watch the actual cross-tab message. The relay is offline, so counting
    // network calls alone would miss a wake suppressed by retry backoff.
    const notice = reader.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const channel = new BroadcastChannel("orbit:collection");
          channel.onmessage = ({ data }) => {
            if (data === "progress") return;
            channel.close();
            resolve(data);
          };
        }),
    );
    await button(writer, "Clear history").click();
    assert.equal(await notice, "workspace");
    assert.deepEqual(errors, []);
  },
);

test(
  "a warm browser keeps untouched rows but resets previews and edited searches",
  options,
  async (t) => {
    const { reader, errors } = await tabs(t);
    await reader.bringToFront();
    const open = () => button(reader, "Card browser").click();
    const leave = () => button(reader, "Deck library").click();
    const field = reader.getByRole("searchbox", { name: "Search cards" });
    const preview = reader.locator(".inline-card-preview iframe");
    await open();
    await preview.waitFor();
    await reader.locator('[aria-label="Loading sources"]').waitFor({ state: "detached" });
    const row = await button(reader, "Largest planet?").elementHandle();
    await leave();
    await preview.waitFor({ state: "detached" });
    assert.equal(await field.count(), 0);
    assert.ok(await row.evaluate((el) => !!el.closest("[inert]")));
    // The parked browser must not consume the edit-note shortcut.
    assert.ok(
      await reader.evaluate(() =>
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            code: "KeyE",
            ctrlKey: true,
            shiftKey: true,
            cancelable: true,
          }),
        ),
      ),
    );
    await open();
    await preview.waitFor();
    assert.ok(await row.evaluate((el) => el.isConnected && !el.closest("[inert]")));
    await reader.keyboard.press("Control+f");
    assert.ok(await field.evaluate((el) => document.activeElement === el));
    await field.fill("planet");
    await field.press("Enter");
    await button(reader, "Largest planet?").waitFor();
    await leave();
    await reader.locator(".browser-editor-workspace").waitFor({ state: "detached" });
    await open();
    await button(reader, "Largest planet?").waitFor();
    assert.equal(await field.inputValue(), "");
    assert.deepEqual(errors, []);
  },
);
