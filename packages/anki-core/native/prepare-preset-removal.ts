import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function preparePresetRemoval(source: string) {
  const path = join(source, "rslib/src/deckconfig/update.rs");
  const before =
    "                    update_deck_limits(updated.normal_mut()?, &req.limits, today);";
  const after =
    "                    // Orbit: reassignment after removal preserves other decks' overrides.\n" +
    "                    if selected_deck_ids.contains(&deck.id) {\n" +
    before +
    "\n                    }";
  const text = readFileSync(path, "utf8");
  if (text.includes(after)) return;
  if (text.split(before).length !== 2) throw Error("Pinned preset-removal patch no longer matches");
  writeFileSync(path, text.replace(before, after));
}
