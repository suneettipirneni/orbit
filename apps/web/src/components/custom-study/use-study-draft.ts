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
  mode: StudyMode;
  kind: CramKind;
  amount: string;
  tags: Map<string, TagChoice>;
  query: string;
  busy: boolean;
  error: string;
  result?: CustomStudyResult;
  undone?: boolean;
}
function initialAmount(source: CustomStudyOptions, mode: StudyMode) {
  if (mode === "newLimit" || mode === "reviewLimit") return String(source[mode]);
  return mode === "cram" ? "100" : "1";
}
export function useStudyDraft(source: CustomStudyOptions, refresh: () => void) {
  const [draft, patch] = useReducer(
    (s: Draft, p: Partial<Draft>) => ({ ...s, ...p }),
    source,
    (options): Draft => ({
      mode: "newLimit",
      query: "",
      amount: initialAmount(options, "newLimit"),
      kind: "new",
      busy: false,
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
    if (draft.busy || !valid || draft.result) return;
    patch({ busy: true, error: "" });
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
      const result = await request("applyCustomStudy", {
        ticket: source.ticket,
        amount,
        ...options,
      });
      patch({ result, busy: false });
      refresh();
    } catch (e) {
      patch({ error: (e as Error).message, busy: false });
    }
  }
  async function undo() {
    if (!draft.result?.canUndo || draft.busy || draft.undone) return;
    patch({ busy: true, error: "" });
    try {
      await request("undoCustomStudy", { ticket: source.ticket });
      patch({ busy: false, undone: true });
      refresh();
    } catch (e) {
      patch({ busy: false, error: (e as Error).message });
    }
  }
  return {
    draft,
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
