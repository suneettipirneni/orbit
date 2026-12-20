import { useButtonAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import type { CramKind, CustomStudyOptions, CustomStudyResult, StudyMode } from "@orbit/contracts";
import { request } from "../../lib/api";

export const modeLabels: Record<StudyMode, string> = {
  newLimit: "Adjust today’s new card limit",
  reviewLimit: "Adjust today’s review limit",
  forgotten: "Review forgotten cards",
  ahead: "Review ahead",
  preview: "Preview new cards",
  cram: "Study by state or tag",
};
export type TagChoice = "any" | "include" | "exclude";
interface Draft {
  /** Determines how to interpret the current input. */
  mode: StudyMode;
  /** Discriminator used to interpret this use study draft. */
  kind: CramKind;
  /** Magnitude of the requested change. */
  amount: string;
  /** Tags attached to the notes. */
  tags: Map<string, TagChoice>;
  /** Search expression used to select matching records. */
  query: string;
  /** Failure to report for the current operation. */
  error: string;
  /** Latest result for study draft. */
  result?: CustomStudyResult;
  /** Whether the change has been reversed. */
  undone?: boolean;
}
function initialAmount(source: CustomStudyOptions, mode: StudyMode) {
  if (mode === "newLimit" || mode === "reviewLimit") return String(source[mode]);
  return mode === "cram" ? "100" : "1";
}
export function useStudyDraft(source: CustomStudyOptions, refresh: () => void) {
  const { pending: busy, run: execute } = useButtonAction();
  const [draft, patch] = useReducer(
    (s: Draft, p: Partial<Draft>) => ({ ...s, ...p }),
    source,
    (options): Draft => ({
      mode: "newLimit",
      query: "",
      amount: initialAmount(options, "newLimit"),
      kind: "new",
      error: "",
      tags: new Map(
        options.tags.map((t) => [t.name, t.exclude ? "exclude" : t.include ? "include" : "any"]),
      ),
    }),
  );
  const limit = draft.mode === "newLimit" || draft.mode === "reviewLimit";
  const min = limit ? -99999 : 1,
    max = draft.mode === "forgotten" ? 30 : 99999;
  const amount = Number(draft.amount);
  const valid =
    !!draft.amount.trim() &&
    Number.isInteger(amount) &&
    amount >= min &&
    amount <= max &&
    (limit || source.total > 0);
  async function apply() {
    if (!valid || draft.result) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        const tags = [...draft.tags];
        const options =
          draft.mode === "cram"
            ? {
                mode: draft.mode,
                kind: draft.kind,
                include: tags.filter(([, v]) => v === "include").map(([t]) => t),
                exclude: tags.filter(([, v]) => v === "exclude").map(([t]) => t),
              }
            : { mode: draft.mode };
        const result = await request(
          "applyCustomStudy",
          {
            ticket: source.ticket,
            amount,
            ...options,
          },
          signal,
        );
        patch({ result });
        refresh();
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  async function undo() {
    if (!draft.result?.canUndo || draft.undone) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        await request("undoCustomStudy", { ticket: source.ticket }, signal);
        patch({ undone: true });
        refresh();
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return {
    draft: { ...draft, busy },
    patch,
    limit,
    min,
    max,
    valid,
    apply,
    undo,
    mode: (mode: StudyMode) => patch({ mode, amount: initialAmount(source, mode), error: "" }),
    tag: (name: string, value: TagChoice) =>
      patch({ tags: new Map(draft.tags).set(name, value), error: "" }),
  };
}
