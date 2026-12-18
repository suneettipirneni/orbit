import { studySetStore } from "./study-sets.ts";
import { cardNetworkCommands } from "./card-network.ts";
import { customSchedulingCommands } from "./custom-scheduling.ts";
import { hourlyReviews } from "./hourly-reviews.ts";
import { cardDistributionCommands } from "./card-distributions.ts";
import { studyPreferenceCommands } from "./study-preferences.ts";
import { randomUUID } from "node:crypto";
import { orbitCommands } from "./sync/orbit-commands.ts";
import { dirname, join } from "node:path";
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
import { profileSync } from "./sync/mode.ts";
import { checkReplicaFiles } from "./replica-files.ts";
import { outlookRevision } from "./outlook-revision.ts";
import { openOrbitSync } from "./orbit-sync.ts";
import { backupFolder } from "./transfers/backups.ts";
import { transferCommands } from "./transfers/index.ts";

export function openOwner(
  source: ProfileSource,
  create: boolean,
  notify: (event: string) => void,
  enqueue: (work: () => void) => void,
) {
  checkReplicaFiles(source.databasePath);
  const core = openCollection(source.databasePath, {
    create,
    language: source.language,
    allowSnapshotReaders: true,
  });
  const collectionId = randomUUID().replaceAll("-", "");
  const profile = source.profile;
  const sets = studySetStore(core, profile, collectionId);
  const browser = sets.tracked("Browser");
  const history = collectionHistory(browser, notify);
  let replaced = false;
  let released = false;
  const outlook = outlookRevision(collectionId);
  const orbit = openOrbitSync(
    core,
    (event) => {
      if (event === "refresh" || event === "orbitWorkspaceRefresh") {
        history.update();
        // A sync can invalidate a revealed turn. Let the review window
        // distinguish it from the student's own edits and ratings.
        notify(event === "refresh" ? "orbitRefresh" : event);
      } else notify(event);
    },
    enqueue,
    (keys, invalidatedByCommit) => {
      // Both locally captured writes and each committed replay prefix
      // pass through here before another command can read the library.
      outlook.observe(keys);
      const invalidated = invalidateReview(keys, invalidatedByCommit);
      if (invalidated) notify("reviewInvalidated");
      return invalidated;
    },
    sets.prepare,
    () => reviewWatch(),
  );
  const sync = profileSync(core, profile, orbit, (event) => {
    if (event === "reopenAfterFullSync") replaced = true;
    else notify(event);
  });
  const { invalidateReview, reviewWatch, ...study } = studyScheduler(
    sets.tracked("Study"),
    orbit?.reviewMedia,
  );
  function revision() {
    return Number(core.query("SELECT total_changes()")[0][0]);
  }
  const { previousNotes, ...editor } = editorCommands(sets.tracked("Editor"));
  const legacySidebar =
    readLegacyProfile(dirname(dirname(source.databasePath)), profile)?.sidebarCollapsed ?? false;
  const routes = {
    ...sets.routes,
    ...cardDistributionCommands(core),
    hourlyReviews: (input: Commands["hourlyReviews"]["input"]) => hourlyReviews(core, input),
    ...studyPreferenceCommands(core, profile),
    ...customSchedulingCommands(core, profile),
    ...cardNetworkCommands(profile, dirname(source.databasePath), () => notify("refresh")),
    ...maintenanceCommands(browser),
    ...deckCommands(browser),
    ...browserCommands(browser),
    browserSearchHistory: browserSearchHistory(core, profile),
    ...editor,
    ...transferCommands(core, {
      profile,
      collectionId,
      language: source.language,
      release: orbit
        ? undefined
        : async () => {
            await sync.anki?.shutdown();
            sets.close();
            core.close();
            released = true;
          },
    }),
    ...libraryCommands(browser, profile, legacySidebar, orbit ? outlook.read : undefined),
    ...study,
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
    noteMediaContext: (): Commands["noteMediaContext"]["output"] => ({
      directory: core.mediaDirectory,
      collectionId,
      profile,
      naming: orbit ? "content" : "anki",
    }),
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
  // The first scheduler read can initialize localOffset and rollover.
  // Do that before observation so opening Home never looks like a user
  // edit to other windows.
  studyTiming(core);
  // Install after opening the replica: paired shelves now exist. Even
  // unpaired profiles need local notifications for non-undoable writes.
  core.invoke("OrbitSync", { action: "observeTables" });
  return {
    routes,
    takeTableChanges: () =>
      core.invoke<{ tables: string[] }>("OrbitSync", { action: "takeTableChanges" }).tables,
    privateRevision: sets.privateRevision,
    outlook,
    history,
    orbit,
    sync: {
      ...sync,
      routes: {
        ...sync.routes,
        ...orbitCommands(
          orbit,
          source.pauseFile ?? join(dirname(source.databasePath), "orbit-sync.paused"),
        ),
      },
    },
    get released() {
      return released;
    },
    get replaced() {
      return replaced;
    },
    async close(backup: boolean) {
      orbit?.close();
      await sync.anki?.shutdown();
      try {
        if (backup)
          core.invoke("CreateBackup", {
            backupFolder: backupFolder(core),
            force: false,
            waitForCompletion: true,
          });
      } finally {
        sets.close();
        core.close();
      }
    },
  };
}
