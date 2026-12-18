import { copyFileSync } from "node:fs";
import { join } from "node:path";
import { openCollection } from "../../../../packages/anki-core/src/index.ts";
import { setMidStudyDay } from "../../../../packages/anki-renderer/test/study-clock.ts";
import { setConfig } from "../../../../packages/collection/src/native/config.ts";
import { filteredCommands } from "../../../../packages/collection/src/native/decks/filtered.ts";

export const scenarios = ["fsrs", "custom", "filtered", "preview", "rollover"] as const;
export type Scenario = (typeof scenarios)[number];

// One fresh card per scenario. Sharing the file gives every scheduler
// the same card ID (part of the interval fuzz seed), deck, creation day
// and preset. The independent reader never sees Orbit tables or packets.
//
//   ordinary Anki seed -----+-----> stock Anki
//                           |
//                           +-----> enroll once --> Mac + phone copies
export function prepareSeed(folder: string, scenario: Scenario, key: string) {
  const plain = join(folder, "plain.anki2");
  const paired = join(folder, "paired.anki2");
  let deckId = 1;
  {
    using db = openCollection(plain, { create: true });
    setMidStudyDay(db);
    setConfig(db, "fsrs", scenario === "fsrs");
    const { ntid } = db.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    const note = db.invoke<{ fields: string[] }>("NewNote", { ntid });
    note.fields = ["First planet", "Mercury"];
    db.invoke("AddNote", { note, deckId: 1 });
    if (scenario === "rollover") {
      // The next day begins about 12 hours from now. A learning step
      // of 18 hours must cross the cutoff but is shorter than 24 hours.
      const { json } = db.invoke<{ json: string }>("GetDeckConfigLegacy", { dcid: 1 });
      const preset = JSON.parse(Buffer.from(json, "base64").toString());
      preset.new.delays = [18 * 60, 24 * 60];
      db.invoke("AddOrUpdateDeckConfigLegacy", {
        json: Buffer.from(JSON.stringify(preset)).toString("base64"),
      });
    }
    if (scenario === "filtered" || scenario === "preview") {
      const filters = filteredCommands(db);
      deckId = filters.buildFilter({
        ...filters.filteredOptions({ deckId: 0 }).draft,
        name: "Practice",
        reschedule: scenario === "filtered",
        terms: [{ search: "deck:Default", limit: 1, order: 0 }],
      }).id;
      db.invoke("SetCurrentDeck", { did: deckId });
    }
  }
  copyFileSync(plain, paired);
  using db = openCollection(paired);
  db.invoke("OrbitSync", { action: "enable", key });
  return { plain, paired, deckId };
}
