import { useButtonAction } from "@orbit/react-hooks";
import { useReducer } from "react";
import { useExitGuard } from "../workspace/use-exit-guard";
import type { FieldDefinition } from "@orbit/contracts";
import { request } from "../../lib/api";
import { initialDraft, reduceDraft } from "./field-draft";

export interface FieldFormProps {
  /** Schema used to edit the selected field. */
  def: FieldDefinition;
  /** Note types available in the collection. */
  models: { id: number; name: string }[];
  /** Reports the chosen item to the owner. */
  choose: (id: number) => void;
  /** Dismisses the current surface. */
  close: () => void;
  /** Notifies the owner after a successful save. */
  saved: () => void;
}
export function useFieldForm({ def, choose, close, saved }: FieldFormProps) {
  const { pending: busy, run: execute } = useButtonAction();
  const [s, dispatch] = useReducer(reduceDraft, def, initialDraft);
  const patch = (
    p: Partial<Pick<typeof s, "name" | "selected" | "sort" | "error" | "confirm" | "renaming">>,
  ) => dispatch({ type: "patch", patch: p });
  const fields = s.rows.map(({ key, ...row }) => ({ ...row, source: key < 0 ? null : key }));
  const sortIndex = s.rows.findIndex((r) => r.key === s.sort);
  const dirty =
    s.name !== def.name ||
    sortIndex !== def.sortIndex ||
    JSON.stringify(fields) !== JSON.stringify(def.fields);
  const removed = def.fields.filter((f) => !fields.some((row) => row.source === f.source));
  useExitGuard("Note fields", dirty, busy);
  function leave(target: number | "close") {
    if (dirty) patch({ confirm: target });
    else if (target === "close") close();
    else choose(target);
  }
  async function save() {
    const invalid = s.rows.find(
      (row) => !row.font.trim() || !Number.isInteger(row.size) || row.size < 1 || row.size > 999,
    );
    if (invalid) {
      patch({
        selected: invalid.key,
        error: "Enter a font family and a whole-number size from 1 to 999 px.",
      });
      return;
    }
    if (removed.length && s.confirm !== "remove") {
      patch({ confirm: "remove" });
      return;
    }
    return execute(async (signal) => {
      patch({ error: "", confirm: undefined });
      try {
        await request(
          "saveFields",
          {
            modelId: def.modelId,
            revision: def.revision,
            name: s.name,
            fields,
            sortIndex,
            ...(removed.length ? { confirmedRemovalCount: def.notes } : {}),
          },
          signal,
        );
        saved();
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  return { s: { ...s, busy }, patch, dispatch, dirty, removed, leave, save };
}
