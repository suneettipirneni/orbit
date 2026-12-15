import { activeStudyFrame } from "./active-study-frame.ts";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { openCollection } from "../../../packages/anki-core/src/index.ts";
import {
  startWorkspaceEngine,
  type WorkspaceCall,
} from "../../../packages/collection/src/native/engine.ts";

// Deliberately avoid the paired fixture. No invitation, sync key, Anki
// account or relay exists at any point in this collection's lifetime.
test(
  "a local workspace saves decks and grades across restart without a sync server",
  {
    skip: !process.env.ORBIT_SYNC_BROWSER,
    timeout: 35000,
  },
  async (t) => {
    const { chromium } = await import("playwright-core");
    const { listen } = await import("../../api/src/server.ts");
    const root = mkdtempSync(join(tmpdir(), "orbit-local-"));
    const databasePath = join(root, "collection.anki2");
    const source = { databasePath, profile: "User 1", automaticSync: true };
    t.after(() => rmSync(root, { recursive: true, force: true }));
    {
      using db = openCollection(databasePath, { create: true });
      const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
      for (const fields of [
        ["First planet?", "Mercury"],
        ["Second planet?", "Venus"],
      ]) {
        const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
        note.fields = fields;
        db.invoke("AddNote", { note, deckId: "1" });
      }
    }
    const engine = startWorkspaceEngine(source);
    // Interrupt the worker reply after a successful local grade. The
    // review session must recover the original ticket and advance once.
    const grades: string[] = [];
    const bridge: WorkspaceCall = async (command, input) => {
      const result = await engine.call(command, input);
      if (command === "schedulerGrade" || command === "schedulerGradeResult") grades.push(command);
      if (command === "schedulerGrade") throw Error("Lost local grade reply");
      return result;
    };
    const api = await listen(Object.assign(bridge, engine.call), false);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const page = await browser.newPage({ reducedMotion: "reduce" });
      const unexpected: string[] = [];
      const commands: string[] = [];
      page.on("pageerror", (error) => unexpected.push(error.message));
      // The browser still needs the local app process to read SQLite.
      // Block and record requests to any other host, even if they would
      // normally fail silently while the user continues studying.
      const origins = new Set([new URL(api.url).origin]);
      await page.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        // Card HTML runs on its own loopback port to isolate it from
        // the workspace API. Its JS, CSS and fonts use that same port.
        if (
          url.protocol === "http:" &&
          url.hostname === "127.0.0.1" &&
          url.pathname.endsWith("/.orbit-frame")
        )
          origins.add(url.origin);
        if (!origins.has(url.origin)) {
          unexpected.push(url.origin);
          return route.abort();
        }
        if (url.pathname === "/api") {
          const { command } = request.postDataJSON();
          commands.push(command);
          // Simulate the local bridge failing after SQLite committed.
          // No cloud account or replica key exists to help the editor.
          if (command === "saveNote") {
            const saved = await route.fetch();
            assert.equal(saved.status(), 200);
            return route.abort("connectionreset");
          }
        }
        await route.continue();
      });
      await page.goto(api.url);
      const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
      await button("New deck").click();
      await page.getByPlaceholder("Deck name").fill("Biology");
      await button("Create deck").click();
      await page.locator('.queue button[aria-label="Biology"]').first().waitFor();
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await page.locator('.queue button[aria-label="Default"]').first().click();
      await button("Study deck").click();
      const frame = activeStudyFrame(page);
      const face = (text: string) => frame.getByText(text, { exact: true }).waitFor();
      await face("First planet?");
      await button("Show answer").click();
      await face("Mercury");
      await button("Easy").click();
      await face("Second planet?");
      assert.deepEqual(grades, ["schedulerGrade", "schedulerGradeResult"]);
      await button("End session").click();
      await button("Back to library").waitFor();
      assert.equal(await page.getByText(/before switching devices/).count(), 0);
      await button("Back to library").click();
      await button("Card browser").click();
      await button("First planet?").click();
      await button("Edit note").click();
      await page
        .locator('[contenteditable="true"]')
        .filter({ hasText: "First planet?" })
        .first()
        .fill("Nearest planet?");
      await button("Save changes").click();
      await button("Nearest planet?").waitFor();
      assert.deepEqual(
        commands.filter((name) => name.startsWith("saveNote")),
        ["saveNote", "saveNoteResult"],
      );
      assert.deepEqual(unexpected, []);
      assert.deepEqual(
        commands
          .filter((name) => /^orbit(LocalStatus|MediaStatus|SyncStep|MediaStep)$/.test(name))
          .sort(),
        ["orbitLocalStatus", "orbitMediaStatus"],
      );
      assert.equal((await engine.call("syncOverview", {})).signedIn, false);
      assert.equal((await engine.call("library", {})).reviewed, 1);
    } finally {
      await browser.close();
      await api.close();
      await engine.call("quitWorkspace", {});
      await engine.closed;
    }

    using db = openCollection(databasePath);
    assert.deepEqual(db.query("SELECT name FROM decks WHERE name='Biology'"), [["Biology"]]);
    assert.deepEqual(db.query("SELECT ease FROM revlog"), [[4]]);
    assert.deepEqual(db.query("SELECT sfld FROM notes WHERE sfld='Nearest planet?'"), [
      ["Nearest planet?"],
    ]);
    assert.deepEqual(
      db.query(
        "SELECT name FROM sqlite_schema WHERE name IN ('orbit_stream','orbit_outbox','orbit_media_jobs')",
      ),
      [],
    );
    assert.equal(existsSync(join(root, "orbit-sync.json")), false);
  },
);

test(
  "a first launch on Mac opens a local profile without asking for credentials",
  {
    skip: !process.env.ORBIT_TEST_ELECTRON,
    timeout: 35000,
  },
  async (t) => {
    const { _electron } = await import("playwright-core");
    // Start with an empty data directory so neither saved preferences
    // nor another installation's Anki account can affect the first launch.
    const root = mkdtempSync(join(tmpdir(), "orbit-first-launch-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const app = await _electron.launch({
      executablePath: process.env.ORBIT_TEST_ELECTRON,
      args: [fileURLToPath(new URL("../../desktop", import.meta.url))],
      env: { ...process.env, ORBIT_DATA_DIR: root } as Record<string, string>,
      timeout: 15000,
    });
    try {
      const page = await app.firstWindow();
      page.setDefaultTimeout(8000);
      const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
      await button("New deck").click();
      await page.getByPlaceholder("Deck name").fill("Local");
      await button("Create deck").click();
      await page.locator('.queue button[aria-label="Local"]').first().waitFor();
      await button("Sync").click();
      await page.getByText("This collection is local.", { exact: false }).waitFor();
      await button("Sign in to sync").waitFor();
    } finally {
      await app.close();
    }
    const profile = join(root, "User 1");
    assert.equal(existsSync(join(profile, "orbit-sync.json")), false);
    using db = openCollection(join(profile, "collection.anki2"));
    assert.deepEqual(db.query("SELECT name FROM decks WHERE name='Local'"), [["Local"]]);
  },
);
