import type { CoreCollection } from "@orbit/anki-core";
import type { Commands } from "@orbit/contracts";
import { createBackup } from "../transfers/backups.ts";
import { checkMedia, trashUnused } from "./media.ts";
import { emptyCardCommands } from "./empty-cards.ts";

export function maintenanceCommands(core: CoreCollection) {
  return {
    ...emptyCardCommands(core),
    mediaCheck: () => checkMedia(core),
    trashUnused: ({ ids }: Commands["trashUnused"]["input"]) => trashUnused(core, ids),
    restoreMediaTrash() {
      core.invoke("RestoreTrash");
      return checkMedia(core);
    },
    repairDatabase() {
      createBackup(core);
      const { problems } = core.invoke<{ problems: string[] }>("CheckDatabase");
      // database-check-rebuilt, Anki 26.09.4's generated Fluent key.
      const { val: summary } = core.invoke<{ val: string }>("TranslateString", {
        moduleIndex: 10,
        messageIndex: 17,
      });
      return { checked: Date.now(), repairs: problems, summary };
    },
  };
}
