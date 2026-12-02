import { cardNetworkCommands } from "./card-network.ts";
import { customSchedulingCommands } from "./custom-scheduling.ts";
import { hourlyReviews } from "./hourly-reviews.ts";
import { cardDistributionCommands } from "./card-distributions.ts";
import { studyPreferenceCommands } from "./study-preferences.ts";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { openCollection } from "@orbit/anki-core";
import { studyScheduler } from "@orbit/anki-renderer/node";
import type { Commands } from "@orbit/contracts";
import { browserSearchHistory } from "./browser/search-history.ts";
import { browserCommands } from "./browser/index.ts";
import { missingDeck } from "./browser/records.ts";
import { deckCommands } from "./decks/index.ts";
import { editorCommands } from "./editor/index.ts";
import type { ProfileSource } from "./engine.ts";
import { collectionHistory } from "./history.ts";
import { readLegacyProfile } from "./legacy-profile/index.ts";
import { libraryCommands, studyTiming } from "./library.ts";
import { maintenanceCommands } from "./maintenance/index.ts";
import { createSyncController } from "./sync/index.ts";
import { backupFolder } from "./transfers/backups.ts";
import { transferCommands } from "./transfers/index.ts";

export function openOwner(source: ProfileSource, create: boolean, notify: (event: string) => void) {
  const core = openCollection(source.databasePath, {
    create,
    language: source.language,
    allowSnapshotReaders: true,
  });
  const collectionId = randomUUID().replaceAll("-", "");
  const profile = source.profile;
  const history = collectionHistory(core, notify);
  let replaced = false;
  let released = false;
  const sync = createSyncController(core, profile, (event) => {
    if (event === "reopenAfterFullSync") replaced = true;
    else notify(event);
  });
  function revision() {
    return Number(core.query("SELECT total_changes()")[0][0]);
  }
  const { previousNotes, ...editor } = editorCommands(core);
  const legacySidebar =
    readLegacyProfile(dirname(dirname(source.databasePath)), profile)?.sidebarCollapsed ?? false;
  const routes = {
    ...cardDistributionCommands(core),
    hourlyReviews: (input: Commands["hourlyReviews"]["input"]) => hourlyReviews(core, input),
    ...studyPreferenceCommands(core, profile),
    ...customSchedulingCommands(core, profile),
    ...cardNetworkCommands(profile, dirname(source.databasePath), () => notify("refresh")),
    ...maintenanceCommands(core),
    ...deckCommands(core),
    ...browserCommands(core),
    browserSearchHistory: browserSearchHistory(core, profile),
    ...editor,
    ...transferCommands(core, {
      profile,
      collectionId,
      language: source.language,
      async release() {
        await sync.shutdown();
        core.close();
        released = true;
      },
    }),
    ...libraryCommands(core, profile, legacySidebar),
    ...studyScheduler(core),
    applyCollectionHistory: history.apply,
    collectionReadContext(input: Commands["collectionReadContext"]["input"]) {
      const timing = input.includeClock || input.includeStudyTiming ? studyTiming(core) : undefined;
      return {
        databasePath: core.databasePath,
        collectionId,
        ...(input.includeRevision && { revision: revision() }),
        ...(input.includeDeckLabel && { missingDeck: missingDeck(core) }),
        ...(input.includeStudyTiming && { studyTiming: timing }),
        ...(input.includePreviousNotes && { previousNotes: previousNotes() }),
        ...(input.includeClock && {
          clock: { today: timing!.today, now: Math.floor(Date.now() / 1000) },
        }),
      };
    },
    noteMediaContext: () => ({ directory: core.mediaDirectory, collectionId, profile }),
    mediaUsageContext(input: Commands["mediaUsageContext"]["input"]) {
      if (input.collectionId !== collectionId || input.profile !== profile)
        throw Error("The open collection changed.");
      return {
        databasePath: core.databasePath,
        revision: revision(),
        missingDeck: missingDeck(core),
      };
    },
  };
  history.update();
  return {
    routes,
    history,
    sync,
    get released() {
      return released;
    },
    get replaced() {
      return replaced;
    },
    async close(backup: boolean) {
      await sync.shutdown();
      try {
        if (backup)
          core.invoke("CreateBackup", {
            backupFolder: backupFolder(core),
            force: false,
            waitForCompletion: true,
          });
      } finally {
        core.close();
      }
    },
  };
}
