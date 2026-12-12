import { useReducer } from "react";
import type { ImportOptions, ImportReport, TextPreview } from "@orbit/contracts";
import { request } from "../../lib/api";
import { reparseOptions } from "./mapping";

interface State {
  file: TextPreview;
  options: ImportOptions;
  pending: boolean;
  phase?: "Reading file" | "Importing notes" | "Closing import";
  error?: string;
  result?: ImportReport;
}
export function useTextImport(initial: TextPreview, close: () => void) {
  const [s, patch] = useReducer(
    (state: State, change: Partial<State>) => ({ ...state, ...change }),
    { file: initial, options: initial.defaults, pending: false },
  );
  const setOptions = (change: Partial<ImportOptions>) =>
    patch({ options: { ...s.options, ...change }, error: undefined });
  async function parse(delimiter: number) {
    patch({ pending: true, phase: "Reading file", error: undefined });
    try {
      const file = await request("parseImport", { token: s.file.token, delimiter });
      patch({
        file,
        options: reparseOptions(s.file, file, s.options),
        pending: false,
      });
    } catch (e) {
      patch({ pending: false, error: (e as Error).message });
    }
  }
  async function finish(cancel: boolean) {
    patch({
      pending: true,
      phase: cancel ? "Closing import" : "Importing notes",
      error: undefined,
    });
    try {
      if (cancel) {
        await request("discardImport", { token: s.file.token });
        close();
      } else {
        const result = await request("commitImport", { token: s.file.token, options: s.options });
        patch({ result, pending: false });
      }
    } catch (e) {
      patch({ pending: false, error: (e as Error).message });
    }
  }
  return { s, setOptions, parse, finish };
}
