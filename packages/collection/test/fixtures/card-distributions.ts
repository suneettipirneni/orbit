import { openCollection } from "@orbit/anki-core";
import { libraryCommands } from "../../src/native/library.ts";
import { seedSidebar } from "./browser-sidebar.ts";

export function seedDistributions(path: string) {
  const { fern, moss, quartz } = seedSidebar(path);
  using core = openCollection(path);
  libraryCommands(core, "User 1").createDeck({ name: "Archive" });
  const cardOf = (id: number) =>
    core.invoke<{ ids: string[] }>("SearchCards", { search: "nid:" + id }).ids[0];
  const classic = core.invoke<object>("GetCard", { cid: cardOf(fern) });
  const fsrs = core.invoke<object>("GetCard", { cid: cardOf(moss) });
  core.invoke("UpdateCards", {
    cards: [
      { ...classic, ctype: 2, queue: -1, interval: 20, easeFactor: 2500 },
      {
        ...fsrs,
        ctype: 2,
        queue: 2,
        interval: 21,
        memoryState: { difficulty: 5, stability: 21.3 },
        lastReviewTimeSecs: Math.floor(Date.now() / 1000),
      },
    ],
  });
  core.invoke("BuryOrSuspendCards", { mode: "BURY_USER", cardIds: [cardOf(quartz)] });
  const prefs = core.invoke<object>("GetGraphPreferences");
  core.invoke("SetGraphPreferences", {
    ...prefs,
    cardCountsSeparateInactive: true,
    futureDueShowBacklog: false,
    calendarFirstDayOfWeek: "FRIDAY",
  });
  return { classicId: cardOf(fern), fsrsId: cardOf(moss) };
}
