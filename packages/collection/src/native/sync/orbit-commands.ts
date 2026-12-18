import type { Commands } from "@orbit/contracts";
import type { openOrbitSync } from "../orbit-sync.ts";
import { transferPause } from "../transfer-pause.ts";

type OrbitCommand = Extract<keyof Commands, `orbit${string}`>;
type OrbitRoutes = {
  [K in OrbitCommand]: (
    input: Commands[K]["input"],
  ) => Commands[K]["output"] | Promise<Commands[K]["output"]>;
};

// These are the native operations behind the shared TypeScript scheduler.
// A missing replica returns null on a probe, so opening a local collection
// never requires a server. Conflict inspection is also used by detached
// card windows, where an unpaired card simply has no alternatives.
export function orbitCommands(
  orbit: ReturnType<typeof openOrbitSync>,
  pauseFile: string,
): OrbitRoutes {
  const pause = orbit && transferPause(pauseFile, orbit.interrupt);

  function step(channel: "collection" | "media", wait: boolean) {
    if (!orbit) return null;
    // A sleeping tab can miss a preference broadcast. Admit both channels
    // here, in the same queue as the command that changes the preference.
    if (pause?.read()) throw Error("Transfers paused.");
    return (channel === "collection" ? orbit : orbit.media).step(wait === true);
  }

  return {
    orbitPause({ paused }) {
      if (!pause) return null;
      return paused === undefined ? pause.read() : pause.write(paused);
    },
    orbitSyncStep: ({ wait }) => step("collection", wait),
    orbitMediaStep: ({ wait }) => step("media", wait),
    orbitMediaConflictPage: ({ before, name }) =>
      orbit?.media.conflicts(before, name) ?? { entries: [], next: null },
    orbitMediaStatus: () => orbit?.media.status() ?? null,
    orbitUploadStatus: ({ operationId }) => orbit?.uploadStatus(operationId) ?? null,
    orbitLocalStatus: () => orbit?.status() ?? null,
    orbitConflictPage: ({ before, cardId }) =>
      orbit?.inspect(before, cardId) ?? { entries: [], next: null, total: 0 },
    orbitResolveConflict({ id, version, choice }) {
      if (!orbit) throw Error("This collection is not paired with Orbit Sync.");
      return orbit.resolve({ id, version, choice });
    },
  };
}
