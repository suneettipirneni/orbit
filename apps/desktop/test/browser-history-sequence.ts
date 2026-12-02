import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import type { DatabaseSync } from "node:sqlite";
import type { ElectronApplication } from "playwright-core";

export async function verifyBrowserHistorySequence(app: ElectronApplication, db: DatabaseSync) {
  const snapshot = () =>
    JSON.stringify({
      cards: db.prepare("select id,queue,flags from cards order by id").all(),
      notes: db.prepare("select id,tags from notes order by id").all(),
    });
  async function dispatch(id: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const ready = await app.evaluate(({ Menu }, id) => {
        const item = Menu.getApplicationMenu()?.getMenuItemById(id);
        if (!item?.enabled) return false;
        item.click();
        return true;
      }, id);
      if (ready) return;
      await delay(50);
    }
    assert.fail(`Unavailable native command: ${id}`);
  }
  async function settled(expected?: string, previous?: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const actual = snapshot();
      if (expected ? actual === expected : actual !== previous) {
        // History availability is delivered independently from the database write.
        await delay(150);
        return actual;
      }
      await delay(50);
    }
    assert.fail("Native history did not restore the expected collection state");
  }
  const states = [snapshot()];
  for (const command of ["browser-toggle-flag-6", "browser-toggle-suspend", "toggle-note-mark"]) {
    await dispatch(command);
    states.push(await settled(undefined, states.at(-1)));
  }
  for (let index = states.length - 2; index >= 0; index--) {
    await dispatch("collection-undo");
    await settled(states[index]);
  }
  for (let index = 1; index < states.length; index++) {
    await dispatch("collection-redo");
    await settled(states[index]);
  }
  // Return the fixture to its original state for the remaining interaction checks.
  for (let index = states.length - 2; index >= 0; index--) {
    await dispatch("collection-undo");
    await settled(states[index]);
  }
}
