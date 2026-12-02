import { useEffect, useReducer } from "react";
import { request } from "../../lib/api";
interface State {
  backOnly: boolean;
  loaded: boolean;
  saving: boolean;
  error?: string;
}
type Action =
  | { type: "loaded"; backOnly: boolean }
  | { type: "saving" }
  | { type: "error"; error: string };
function reduce(state: State, action: Action): State {
  if (action.type === "loaded") return { backOnly: action.backOnly, loaded: true, saving: false };
  if (action.type === "saving") return { ...state, saving: true, error: undefined };
  return { ...state, loaded: true, saving: false, error: action.error };
}
export function usePreviewPreferences() {
  const [state, dispatch] = useReducer(reduce, { backOnly: false, loaded: false, saving: false });
  useEffect(() => {
    let current = true;
    void request("previewPreferences", {}).then(
      ({ backOnly }) => {
        if (current) dispatch({ type: "loaded", backOnly });
      },
      (error: Error) => {
        if (current) dispatch({ type: "error", error: error.message });
      },
    );
    return () => {
      current = false;
    };
  }, []);
  async function change(backOnly: boolean) {
    if (!state.loaded || state.saving) return;
    dispatch({ type: "saving" });
    try {
      await request("setPreviewBackOnly", { enabled: backOnly });
      dispatch({ type: "loaded", backOnly });
    } catch (error) {
      dispatch({ type: "error", error: (error as Error).message });
    }
  }
  return { ...state, change };
}
