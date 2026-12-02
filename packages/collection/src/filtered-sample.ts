import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openCollection, type CoreCollection } from "@orbit/anki-core";
import { renderBrowserFaces, snapshotAnkiDatabase } from "@orbit/anki-renderer/node";
import type { FilteredDraft } from "@orbit/contracts";
import { readFilteredPreview } from "./filtered-preview.ts";
import { filteredDeckConfig } from "./filtered-sample-config.ts";

const answerBreak = /<hr\b(?=[^>]*\s+id\s*=\s*(?:"answer"|'answer'|answer(?=[\s/>])))[^>]*>/i;

function sample(core: CoreCollection, draft: FilteredDraft) {
  const config = filteredDeckConfig(core, { ...draft, allowEmpty: true });
  const { id } = core.invoke<{ id: string }>("AddOrUpdateFilteredDeck", config);
  const did = Number(id);
  const total = Number(core.query("SELECT count(*) FROM cards WHERE did=?", [did])[0][0]);
  const ids = core.query("SELECT id FROM cards WHERE did=? ORDER BY due,id LIMIT 20", [did]);
  // Render in the original deck context, including {{Deck}} and {{Subdeck}}.
  core.invoke("Undo");
  const timing = core.invoke<{ daysElapsed: number }>("SchedTimingToday");
  const line = (text: string) => {
    const { val } = core.invoke<{ val: string }>("HtmlToTextLine", {
      text,
      preserveMediaFilenames: true,
    });
    return [...val].slice(0, 350).join("");
  };
  const rows = ids.map(([key]) => {
    const cardId = Number(key);
    const { question, answer } = renderBrowserFaces(core, cardId);
    const divider = answerBreak.exec(answer);
    return {
      id: cardId,
      question: line(question),
      answer: line(divider ? answer.slice(divider.index + divider[0].length) : answer),
    };
  });
  return { total, rows, clock: { today: timing.daysElapsed, now: Math.floor(Date.now() / 1000) } };
}

export async function previewFilter(path: string, draft: FilteredDraft) {
  const directory = await mkdtemp(join(tmpdir(), "orbit-filter-preview-"));
  try {
    const snapshot = join(directory, "collection.anki2");
    await snapshotAnkiDatabase(path, snapshot);
    const core = openCollection(snapshot);
    let source;
    try {
      source = sample(core, draft);
    } finally {
      core.close();
    }
    return readFilteredPreview(snapshot, source);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
