import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openCollection } from "@orbit/anki.js";

async function seedProfile(directory: string, fronts: string[], answer: string) {
  const profile = join(directory, "User 1");
  await mkdir(profile, { recursive: true });
  const core = openCollection(join(profile, "collection.anki2"), { create: true });
  try {
    const { ntid } = core.invoke<{ ntid: string }>("GetNotetypeIdByName", { val: "Basic" });
    for (const front of fronts) {
      const note = core.invoke<{ fields: string[] }>("NewNote", { ntid });
      note.fields = [front, answer];
      core.invoke("AddNote", { note, deckId: 1 });
    }
    return core;
  } catch (error) {
    core.close();
    throw error;
  }
}

export async function seedBrowser(directory: string) {
  using _core = await seedProfile(directory, ["Specimen 0", "Specimen 1", "Specimen 2"], "Answer");
}

export async function seedLecture(directory: string, suspended?: number) {
  const core = await seedProfile(
    directory,
    [
      "What determines net filtration pressure?",
      "Where is renin released?",
      "Which cells form the filtration slits?",
      "What does the macula densa detect?",
      "How is filtration fraction calculated?",
      "Where is most filtered water reabsorbed?",
    ],
    "Example answer",
  );
  const rows = core.query(
    "SELECT c.id,n.guid FROM cards c JOIN notes n ON c.nid=n.id ORDER BY c.id DESC",
  );
  const ids = rows.map(([id]) => Number(id));
  core.invoke("BuryOrSuspendCards", { cardIds: ids.slice(0, suspended), mode: "SUSPEND" });
  return { core, ids, rows };
}
