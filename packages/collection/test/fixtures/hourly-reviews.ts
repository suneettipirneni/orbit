import { openCollection } from "@orbit/anki-core";
import { libraryCommands, studyTiming } from "../../src/native/library.ts";
import { seedSidebar } from "./browser-sidebar.ts";

export function seedHourlyReviews(path: string) {
  const { moss, shale } = seedSidebar(path);
  using core = openCollection(path);
  libraryCommands(core, "User 1").createDeck({ name: "Archive" });
  const card = (nid: number) => core.invoke<{ cids: string[] }>("CardsOfNote", { nid }).cids[0];
  const fernDeck = card(moss),
    rocks = card(shale);
  const cutoff = studyTiming(core).cutoff * 1000;
  const day = 86_400_000;
  const entries: { id: number; kind: number; rating: number; scoped: boolean }[] = [];
  function log(id: number, rating: number, kind: number, scoped = true) {
    core.query("insert into revlog values (?,?,0,?,4,3,2500,1500,?)", [
      id,
      scoped ? fernDeck : rocks,
      rating,
      kind,
    ]);
    entries.push({ id, rating, kind, scoped });
  }
  for (let hour = 0; hour < 24; hour++) {
    const count = [1, 0, 0, 0, 0, 0, 1, 3, 5, 8, 12, 11, 9, 6, 4, 1, 3, 6, 10, 12, 6, 2, 1, 0][
      hour
    ];
    for (let i = 0; i < count; i++)
      log(cutoff - 3 * day + hour * 3_600_000 + i, ((i + hour) % 4) + 1, i % 3);
  }
  for (const days of [7, 30, 90, 365]) {
    log(cutoff - days * day, 3, 1);
    log(cutoff - days * day - 1, 1, 1);
  }
  for (const kind of [3, 4, 5]) log(cutoff - 2 * day + kind, kind === 3 ? 4 : 0, kind);
  log(cutoff - 2 * day + 1000, 4, 1, false);
  return { cutoff, entries };
}
