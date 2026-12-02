import { countLabel } from "./count-label";
import { useReducer } from "react";
import type { DatabaseCheck, DuplicateGroup, EmptyCardReport, MediaCheck } from "@orbit/contracts";
import { request } from "../../lib/api";
export const tabs = ["Media files", "Empty cards", "Duplicates", "Database"] as const;
export type CheckTab = (typeof tabs)[number];
interface State {
  tab: CheckTab;
  pending: boolean;
  error: string;
  media?: MediaCheck;
  empty?: EmptyCardReport;
  cleanup?: { message: string; undoTicket?: string };
  duplicates?: {
    query: string;
    field: string;
    rows: DuplicateGroup[];
    message?: string;
    undoTicket?: string;
  };
  db?: DatabaseCheck;
  finished: Partial<Record<CheckTab, number>>;
}
export function useCollectionChecks(media: MediaCheck | undefined, query: string) {
  const [s, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    {
      tab: "Media files",
      pending: false,
      error: "",
      media,
      finished: media ? { "Media files": media.checked } : {},
    },
  );
  async function run(
    target: CheckTab | "all",
    field: string,
    action?: "trash" | "restore",
    ids?: string[],
  ) {
    if (s.pending) return;
    const checks: CheckTab[] =
      target === "all" ? ["Media files", "Empty cards", "Duplicates"] : [target];
    let finished = s.finished;
    patch({ pending: true, error: "" });
    try {
      for (const tab of checks) {
        patch(tab === "Duplicates" ? { tab, duplicates: undefined } : { tab });
        let result: Partial<State>;
        switch (tab) {
          case "Media files":
            result = {
              media:
                action === "trash"
                  ? await request("trashUnused", { ids: ids || [] })
                  : action === "restore"
                    ? await request("restoreMediaTrash", {})
                    : await request("mediaCheck", {}),
            };
            break;
          case "Empty cards":
            result = { empty: await request("emptyCardCheck", {}) };
            break;
          case "Duplicates":
            result = {
              duplicates: {
                field,
                query: query.trim(),
                rows: await request("findDuplicates", { field, query }),
              },
            };
            break;
          case "Database":
            result = { db: await request("repairDatabase", {}) };
            break;
        }
        finished = { ...finished, [tab]: Date.now() };
        patch({ ...result, finished });
      }
      patch({ pending: false, tab: checks[0] });
    } catch (e) {
      patch({ pending: false, error: (e as Error).message });
    }
  }
  async function cleanup(ticket: string, keepNotes?: boolean) {
    if (s.pending) return;
    patch({ pending: true, error: "" });
    try {
      if (keepNotes === undefined) {
        await request("undoEmptyCardCleanup", { ticket });
        patch({ cleanup: { message: "Cleanup undone." } });
      } else {
        const result = await request("deleteEmptyCards", { ticket, keepNotes });
        patch({
          cleanup: {
            message: result.notes
              ? `Deleted ${countLabel(result.cards, "card")} and ${countLabel(result.notes, "note")}.`
              : `Deleted ${countLabel(result.cards, "empty card")}. All notes were kept.`,
            undoTicket: result.canUndo ? ticket : undefined,
          },
        });
      }
    } catch (error) {
      patch({ error: (error as Error).message });
    }
    try {
      patch({
        empty: await request("emptyCardCheck", {}),
        finished: { ...s.finished, "Empty cards": Date.now() },
      });
    } catch (error) {
      patch({ error: (error as Error).message, empty: undefined });
    } finally {
      patch({ pending: false });
    }
  }
  async function tagDuplicates(undo = false) {
    const report = s.duplicates;
    if (s.pending || !report?.rows.length) return;
    patch({ pending: true, error: "" });
    try {
      if (undo && report.undoTicket) {
        await request("undoTags", { ticket: report.undoTicket });
        patch({ duplicates: { ...report, message: "Tag change undone.", undoTicket: undefined } });
      } else if (!undo) {
        const noteIds = report.rows.flatMap((row) => row.notes);
        const { changed, undoTicket } = await request("changeTags", {
          mode: "add",
          tags: "duplicate",
          noteIds,
        });
        patch({
          duplicates: {
            ...report,
            message: changed
              ? "Tagged " + countLabel(changed, "note") + "."
              : "These notes already have the duplicate tag.",
            undoTicket,
          },
        });
      }
    } catch (error) {
      patch({ error: (error as Error).message });
    } finally {
      patch({ pending: false });
    }
  }
  return { s, run, cleanup, tagDuplicates, select: (tab: CheckTab) => patch({ tab, error: "" }) };
}
