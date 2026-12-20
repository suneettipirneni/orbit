import { config, setConfig } from "../config.ts";
import { browserActions } from "./actions.ts";
import { scheduleCommands } from "./schedule.ts";

import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { cardInspector, cardInfo, catalogSampleFaces, previewFace } from "./inspector.ts";
import { cardGridSource, notePage } from "./grid.ts";
import { findIds } from "./search.ts";
import { studyClock } from "./records.ts";

type Input<K extends keyof Commands> = Commands[K]["input"];
export function browserCommands(core: CoreCollection) {
  return {
    previewPreferences: () => ({ backOnly: config(core, "previewBothSides", false) }),
    setPreviewBackOnly: ({ enabled }: Input<"setPreviewBackOnly">) => {
      setConfig(core, "previewBothSides", enabled);
      return null;
    },
    ...browserActions(core),
    ...scheduleCommands(core),

    browserMatchIds: (input: Input<"browserMatchIds">) => findIds(core, input, input.order),
    previewCardIds: (input: Input<"previewCardIds">) => {
      const ordered = findIds(
        core,
        { ...input, mode: input.mode ?? "cards" },
        { sort: input.sort },
      );
      if (input.mode === "notes") {
        const checked = input.checked && new Set(input.checked);
        const notes = checked ? ordered.filter((id) => checked.has(id)) : ordered;
        return core
          .query(
            `SELECT (SELECT id FROM cards WHERE nid = selected.value ORDER BY ord, id LIMIT 1)
          FROM json_each(?) selected ORDER BY CAST(selected.key AS INTEGER)`,
            [JSON.stringify(notes)],
          )
          .flatMap(([id]) => (id === null ? [] : [Number(id)]));
      }
      if (!input.checked) return ordered;
      const selected = new Set(input.checked);
      return ordered.filter((id) => selected.has(id));
    },
    cardGridSource: (input: Input<"cardGridSource">) => cardGridSource(core, input),
    browseNotes: (input: Input<"browseNotes">) => notePage(core, input),
    noteGridSource: (input: Input<"noteGridSource">) => ({
      ...notePage(core, input),
      ...studyClock(core),
    }),
    previewFace: (input: Input<"previewFace">) => previewFace(core, input),
    cardInspector: (input: Input<"cardInspector">) => cardInspector(core, input.cardId),
    cardInfo: (input: Input<"cardInfo">) => cardInfo(core, input.cardId),
    catalogSampleFaces: (input: Input<"catalogSampleFaces">) =>
      catalogSampleFaces(core, input.cardIds),
  };
}
