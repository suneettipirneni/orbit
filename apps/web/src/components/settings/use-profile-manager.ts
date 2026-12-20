import { useEventListener } from "@orbit/ui/hooks/use-event-listener";
import { readResult, useButtonAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import type { ProfileOperation, ProfileOverview } from "@orbit/contracts";

declare global {
  interface Window {
    /** Desktop bridge for profiles. */
    orbitProfiles?: { run: (operation: ProfileOperation) => Promise<ProfileOverview> };
  }
}
interface State {
  /** Whether the surface is currently visible. */
  open: boolean;
  /** Summary of the current profile state. */
  overview: ProfileOverview | null;
  /** Read started by the owner for this view. */
  source?: ReturnType<typeof readResult<ProfileOverview>>;
  /** Failure to report for the current operation. */
  error: string;
  /** Determines how to interpret the current input. */
  mode: "list" | "create" | "rename" | "remove";
  /** Current selection in the use profile manager. */
  selected: string;
  /** Name identifying this use profile manager. */
  name: string;
}
const initial: State = {
  open: false,
  overview: null,

  error: "",
  mode: "list",
  selected: "",
  name: "",
};
export function useProfileManager() {
  const [state, update] = useReducer(
    (state: State, patch: Partial<State>) => ({ ...state, ...patch }),
    initial,
  );
  const { pending: busy, run: activate } = useButtonAction();
  function run(operation: ProfileOperation) {
    activate(async (signal) => {
      if (!window.orbitProfiles) return;
      update({ error: "" });
      const result = await readResult(window.orbitProfiles.run(operation));
      if (signal.aborted) return;
      if (result.error !== undefined) update({ error: result.error });
      else update({ overview: result.data, mode: "list", name: "", selected: "" });
    });
  }

  function open() {
    if (window.orbitProfiles)
      update({
        ...initial,
        open: true,
        source: readResult(window.orbitProfiles.run({ action: "list" })),
      });
  }
  useEventListener("window", "orbit:profiles", open);

  return { state: { ...state, busy }, update, run };
}
