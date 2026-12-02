import { batchOptimizationCommands } from "./batch-optimization.ts";
import { regularDeckNames } from "./branches.ts";
import { presetCommands } from "./presets.ts";
import type { CoreCollection } from "@orbit/anki-core";
import { organizeCommands } from "./organize.ts";
import { moveBranchCommands } from "./move-branches.ts";
import { deleteDeckCommands } from "./delete.ts";
import { limitCommands } from "./limits.ts";
import { customStudyCommands } from "./custom-study.ts";
import { filteredCommands } from "./filtered.ts";
export function deckCommands(core: CoreCollection) {
  return {
    regularDeckNames: () => regularDeckNames(core),
    ...organizeCommands(core),
    ...moveBranchCommands(core),
    ...deleteDeckCommands(core),
    ...limitCommands(core),
    ...presetCommands(core),
    ...batchOptimizationCommands(core),
    ...customStudyCommands(core),
    ...filteredCommands(core),
  };
}
