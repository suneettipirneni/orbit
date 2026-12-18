import { randomUUID } from "node:crypto";
import { readFileSync, writeSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type * as Engine from "@orbit/anki-core";
import { studyScheduler } from "../../../../packages/anki-renderer/src/node/study/index.ts";

// The copied Node bridge resolves its native addon relative to its own
// file. No production build artifact is ever replaced in order to test a
// crash. The parent opens the resulting collection with the ordinary addon.
const [, , directory, folder] = process.argv;
const entry = pathToFileURL(join(directory, "src/index.ts")).href;
const { openCollection }: typeof Engine = await import(entry);
const { key } = JSON.parse(readFileSync(join(folder, "orbit-sync.json"), "utf8"));
const db = openCollection(join(folder, "collection.anki2"), { allowSnapshotReaders: true });
db.invoke("OrbitSync", { action: "enable", key });
const scheduler = studyScheduler(db);
const question = scheduler.schedulerQueue({ deckId: 1 });
if (!question) throw Error("Expected a due card");
const ticket = randomUUID();
writeSync(2, "orbit-turn:" + ticket + ":" + question.cardId + "\n");
scheduler.schedulerGrade({
  commandId: ticket.replaceAll("-", ""),
  deckId: 1,
  cardId: question.cardId,
  turn: question.turn,
  rating: 3,
  elapsedMs: 1200,
});
throw Error("The commit probe never fired");
