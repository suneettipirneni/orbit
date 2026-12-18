import assert from "node:assert/strict";
import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection } from "@orbit/anki-core";
import type { Page } from "playwright-core";
import { importDeck } from "./import-fixture.ts";

// Create the collection once, before opening either device's journal.
// Synthetic history fills the reader's indexes without using the new
// cards chosen for grading. No synthetic write enters the measured log.
export function seedLibrary(author: string, reader: string) {
  const path = join(author, "collection.anki2");
  {
    using db = openCollection(path);
    importDeck(db, author, 99_997, 1);
    for (let n = Number(db.query("SELECT count(*) FROM decks")[0][0]); n < 500; n++) {
      const deck = db.invoke<{ name: string }>("NewDeck");
      deck.name = "Group " + n;
      db.invoke("AddDeck", deck);
    }
    // 80,000 cards with 12 previous reviews, the first 40,000 with
    // one more. End at least two days ago to keep today's count at zero.
    db.query(
      `WITH RECURSIVE rounds(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM rounds WHERE n<12),
      history AS (SELECT id,row_number() OVER (ORDER BY id) AS seq FROM cards ORDER BY id LIMIT 80000)
      INSERT INTO revlog
      SELECT ? + (80000*n + seq)*30000,id,0,3,30,15,2500,1500,1
      FROM rounds,history WHERE 80000*n + seq <= 1000000`,
      [Date.now() - 30_000_000_000 - 172_800_000],
    );
    assert.deepEqual(
      db.query(`SELECT (SELECT count(*) FROM cards),
      (SELECT count(*) FROM decks),(SELECT count(*) FROM revlog)`),
      [[100000, 500, 1000000]],
    );
  }
  copyFileSync(path, join(reader, "collection.anki2"));
}

// Only a visible, populated metric counts. Wait for two consecutive
// animation frames to include a paint opportunity. Read the text again
// each frame because React can replace the node during a refresh.
export async function visibleUpdate(page: Page, value: number | string) {
  await page.evaluate(async (expected) => {
    const deadline = performance.now() + 7000;
    let visible = false;
    const grade = typeof expected === "number";
    const target = grade ? new Intl.NumberFormat().format(expected) : expected;
    for (;;) {
      await new Promise(requestAnimationFrame);
      const total = document.querySelector<HTMLElement>(
        grade ? ".metric-today article:nth-child(2) strong" : ".queue #deck-1",
      );
      const rect = total?.getBoundingClientRect();
      const matches =
        total?.innerText === target &&
        total.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
        !!rect &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.top >= 0 &&
        rect.bottom <= innerHeight &&
        rect.left >= 0 &&
        rect.right <= innerWidth;
      if (matches && visible) return;
      visible = matches;
      if (performance.now() > deadline)
        throw Error(`Expected ${target}, found ${total?.innerText}`);
    }
  }, value);
}
