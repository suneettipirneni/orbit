import type { CoreCollection } from "@orbit/anki-core";
import type { SyncOverview } from "@orbit/contracts";
import type { openOrbitSync } from "../orbit-sync.ts";
import { idleActivity } from "./activity.ts";
import { collectionCounts } from "./counts.ts";
import { createSyncController } from "./index.ts";

type AnkiController = ReturnType<typeof createSyncController>;

// Pairing belongs to the database. Signing in belongs to the profile.
// They can coexist on disk after migration, so check pairing first.
//
//   openOrbitSync validates the database and its link
//      |-- incomplete pair -> opening fails, no fallback
//      |-- paired ---------> Orbit (even while paused or offline)
//      '-- unpaired -------> local <-- sign out / sign in --> Anki
//
// Only the last path needs an Anki controller. Reading legacy preferences
// on the paired path would expose the previous account and could even
// break study if its settings file was damaged.
export function profileSync(
  core: CoreCollection,
  profile: string,
  orbit: ReturnType<typeof openOrbitSync>,
  notify: (event: string) => void,
) {
  if (!orbit) {
    const anki = createSyncController(core, profile, notify);
    return { anki, routes: anki.routes, start: anki.start };
  }

  function unavailable(): never {
    throw Error("Anki sync is unavailable for an Orbit Sync replica.");
  }
  // Make each new Anki command an explicit decision here too. A renderer
  // may still be holding a prompt or settings dialog from another profile.
  const routes = {
    signInToSync: unavailable,
    cancelSyncSignIn: unavailable,
    checkSyncStatus: unavailable,
    saveSyncSettings: unavailable,
    disconnectSyncAccount: unavailable,
    stopMediaSync: unavailable,
    answerWorkspacePrompt: unavailable,
    workspacePrompt: () => null,
    syncActivity: () => ({ ...idleActivity(), orbit: orbit.status() }),
    syncOverview: (): SyncOverview => {
      const { cards, notes, decks } = collectionCounts(core);
      const status = orbit.status();
      return {
        mode: "orbit",
        orbit: status,
        cards,
        notes,
        decks,
        lastSync: status.lastSync,
        server: "Orbit Sync",
        // These fields describe the legacy settings form. Orbit transport
        // and its pause switch are managed by the shared client.
        account: "",
        endpoint: "",
        settingsVersion: "orbit",
        signedIn: false,
        automatic: false,
        mediaEnabled: false,
        periodicMinutes: 0,
        timeoutSeconds: 60,
      };
    },
  } satisfies AnkiController["routes"];

  return {
    anki: undefined,
    routes,
    start() {
      orbit.wake();
      orbit.media.wake();
    },
  };
}
