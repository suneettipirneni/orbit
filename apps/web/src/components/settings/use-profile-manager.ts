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
  busy: boolean;
  error: string;
  mode: "list" | "create" | "rename" | "remove";
  selected: string;
  name: string;
}
const initial: State = {
  open: false,
  overview: null,
  busy: false,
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
  async function run(operation: ProfileOperation) {
    if (!window.orbitProfiles) return;
    update({ busy: true, error: "" });
    try {
      const overview = await window.orbitProfiles.run(operation);
      update({ overview, busy: false, mode: "list", name: "", selected: "" });
    } catch (error) {
      update({
        busy: false,
        error: error instanceof Error ? error.message : "Could not update profiles.",
      });
    }
  }
  useEffect(() => {
    function open() {
      update({ ...initial, open: true });
      void run({ action: "list" });
    }
    window.addEventListener("orbit:profiles", open);
    return () => window.removeEventListener("orbit:profiles", open);
  }, []);
  return { state, update, run };
}
