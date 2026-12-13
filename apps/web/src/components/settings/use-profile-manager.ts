import { readResult, useButtonAction } from "@orbit/react-hooks";
import { useEffect, useReducer } from "react";
import type { ProfileOperation, ProfileOverview } from "@orbit/contracts";

declare global {
  interface Window {
    orbitProfiles?: { run: (operation: ProfileOperation) => Promise<ProfileOverview> };
  }
}
interface State {
  open: boolean;
  overview: ProfileOverview | null;
  source?: ReturnType<typeof readResult<ProfileOverview>>;
  error: string;
  mode: "list" | "create" | "rename" | "remove";
  selected: string;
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
  useEffect(() => {
    function open() {
      if (window.orbitProfiles)
        update({
          ...initial,
          open: true,
          source: readResult(window.orbitProfiles.run({ action: "list" })),
        });
    }
    window.addEventListener("orbit:profiles", open);
    return () => window.removeEventListener("orbit:profiles", open);
  }, []);
  return { state: { ...state, busy }, update, run };
}
