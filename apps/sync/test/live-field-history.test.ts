import { openPage } from "./fixture.ts";
import assert from "node:assert/strict";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { openCollection } from "@orbit/anki-core";
import { startWorkspaceEngine } from "../../../packages/collection/src/native/engine.ts";
import { replica } from "../../../packages/collection/src/native/orbit-sync.ts";
import { listen } from "../../api/src/server.ts";
import { seeded } from "./initial-media-fixture.ts";

for (const elsewhere of [false, true]) {
  test(
    `late recovery in ${elsewhere ? "another" : "the same"} tab refreshes only the matching open field without another log entry`,
    { skip: !process.env.ORBIT_SYNC_BROWSER, timeout: 30000 },
    async (t) => {
      const { chromium } = await import("playwright-core");
      const { host, open, pair, installed, target, path, cleanup } = await seeded(t);
      await pair();
      const databasePath = join(target, "collection.anki2");
      {
        using db = openCollection(databasePath);
        replica(db, installed());
        const [[nid]] = db.query("SELECT id FROM notes WHERE sfld='Largest planet?'");
        const note = db.invoke<{ fields: string[] }>("GetNote", { nid });
        note.fields[1] = "[sound:turn.mp3] [sound:other.mp3]";
        db.invoke("UpdateNotes", { notes: [note] });
      }
      const sender = open(true);
      unlinkSync(join(host, "turn.mp3"));
      await sender.step(false);
      const receiver = open();
      assert.equal((await receiver.step(false)).cursor, 1);
      await receiver.close();

      // Freeze only the media bridge. Let React read the deletion before its
      // archived bytes arrive. This forces a warm cache hit at the same cursor.
      const engine = startWorkspaceEngine({ databasePath, profile: "Live history" });
      const api = await listen(engine.call, false);
      cleanup.push(async () => {
        engine.close();
        await engine.closed;
        await api.close();
      });
      const browser = await chromium.launch({ channel: "chrome", headless: true });
      cleanup.push(() => browser.close());
      const context = await browser.newContext({ reducedMotion: "reduce" });
      const page = await openPage(cleanup, context);
      page.setDefaultTimeout(6500);
      let release!: () => void;
      const blocked = new Promise<void>((resolve) => {
        release = resolve;
      });
      cleanup.push(release);
      const reads: string[] = [];
      await page.route("**/api", async (route) => {
        const { command, input } = route.request().postDataJSON();
        if (command === "orbitMediaStep") {
          if (elsewhere) return route.fulfill({ status: 503, json: { error: "Offline" } });
          await blocked;
        }
        if (command === "orbitMediaConflictPage") reads.push(input.name);
        await route.continue();
      });
      await page.goto(api.url);
      const button = (name: string) => page.getByRole("button", { name, exact: true }).first();
      for (const label of ["Card browser", "Largest planet?", "Edit note", "Saved versions"])
        await button(label).click();
      const empty = page.getByText("No saved versions for this file.");
      await empty.nth(1).waitFor();
      assert.deepEqual(reads.sort(), ["other.mp3", "turn.mp3"]);
      // Both tabs share the same owner. In the second case the editor
      // cannot receive a successful media response of its own, and must
      // learn about the saved copy while it stays in the background.
      if (elsewhere) {
        const downloader = await context.newPage();
        await downloader.goto(api.url);
      } else release();
      await button("Use earlier version").waitFor();
      assert.equal(await empty.count(), 1);
      assert.deepEqual(reads, ["other.mp3", "turn.mp3", "turn.mp3"]);
      assert(await button("Save changes").isDisabled());
      assert(!existsSync(path("turn.mp3")));
    },
  );
}
