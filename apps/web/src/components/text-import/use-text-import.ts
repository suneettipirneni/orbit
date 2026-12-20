import { useReportAction } from "@orbit/react-hooks";
import { useOptimistic } from "react";
import { useReducer } from "react";
import type { ImportOptions, ImportReport, TextPreview } from "@orbit/contracts";
import { request } from "../../lib/api";
import { reparseOptions } from "./mapping";

interface State {
  /** File selected for this operation. */
  file: TextPreview;
  /** Settings that control this operation. */
  options: ImportOptions;

  /** Failure to report for the current operation. */
  error?: string;
  /** Latest result for text import. */
  result?: ImportReport;
}
export function useTextImport(initial: TextPreview, close: () => void) {
  const { source, pending, execute } = useReportAction();
  const [phase, showPhase] = useOptimistic("");
  const [s, patch] = useReducer(
    (state: State, change: Partial<State>) => ({ ...state, ...change }),
    { file: initial, options: initial.defaults },
  );
  const setOptions = (change: Partial<ImportOptions>) =>
    patch({ options: { ...s.options, ...change }, error: undefined });
  async function parse(delimiter: number) {
    return execute(async (signal) => {
      showPhase("Reading file");
      patch({ error: undefined });
      try {
        const file = await request("parseImport", { token: s.file.token, delimiter }, signal);
        patch({
          file,
          options: reparseOptions(s.file, file, s.options),
        });
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  async function finish(cancel: boolean) {
    return execute(async (signal) => {
      showPhase(cancel ? "Closing import" : "Importing notes");
      patch({
        error: undefined,
      });
      try {
        if (cancel) {
          await request("discardImport", { token: s.file.token }, signal);
          close();
        } else {
          const result = await request(
            "commitImport",
            { token: s.file.token, options: s.options },
            signal,
          );
          patch({ result });
        }
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return { s: { ...s, phase, pending, source }, setOptions, parse, finish };
}
