import { createHash } from "node:crypto";
import type { CoreCollection } from "@orbit/anki-core";
import { modelFor } from "./model.ts";
import { noteSelectionSnapshot } from "./selection.ts";

export function typeContents(core: CoreCollection, modelId: number) {
  const model = modelFor(core, modelId);
  const digest = createHash("sha256").update(JSON.stringify(model));
  let notes = 0,
    cards = 0,
    after: number | null = null;
  while (true) {
    const rows = core.query(
      "SELECT id FROM notes WHERE mid=? " +
        (after === null ? "" : "AND id>? ") +
        "ORDER BY id LIMIT 500",
      after === null ? [modelId] : [modelId, after],
    );
    if (!rows.length) break;
    const ids = rows.map(([id]) => Number(id));
    const batch = noteSelectionSnapshot(core, ids);
    digest.update(batch.digest);
    notes += ids.length;
    cards += batch.cards;
    after = ids[ids.length - 1];
    if (ids.length < 500) break;
  }
  return { model, notes, cards, digest: digest.digest("hex") };
}
