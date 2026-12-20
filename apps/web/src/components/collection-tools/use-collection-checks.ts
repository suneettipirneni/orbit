import { useReportAction } from "@orbit/react-hooks";
import { countLabel } from "./count-label";
import { useReducer } from "react";
import type { DatabaseCheck, DuplicateGroup, EmptyCardReport, MediaCheck } from "@orbit/contracts";
import { request } from "../../lib/api";
export const tabs = ["Media files", "Empty cards", "Duplicates", "Database"] as const;
export type CheckTab = (typeof tabs)[number];
interface State {
  /** Currently selected tab. */
  tab: CheckTab;

  /** Failure to report for the current operation. */
  error: string;
  /** Media resources associated with the collection. */
  media?: MediaCheck;
  /** Content to show when there are no matching items. */
  empty?: EmptyCardReport;
  /** Result of the latest cleanup and its undo information. */
  cleanup?: { message: string; undoTicket?: string };
  /** Policy for handling existing notes. */
  duplicates?: {
    query: string;
    field: string;
    rows: DuplicateGroup[];
    message?: string;
    undoTicket?: string;
  };
  /** Database connection used by the collection owner. */
  db?: DatabaseCheck;
  /** Completion information by check. */
  finished: Partial<Record<CheckTab, number>>;
}
export function useCollectionChecks(media: MediaCheck | undefined, query: string) {
  const { pending, source, execute } = useReportAction();
  const [s, patch] = useReducer(
    (state: State, update: Partial<State>) => ({ ...state, ...update }),
    {
      tab: "Media files",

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
    return execute(async (signal) => {
      const checks: CheckTab[] =
        target === "all" ? ["Media files", "Empty cards", "Duplicates"] : [target];
      let finished = s.finished;
      patch({ error: "" });
      try {
        for (const tab of checks) {
          patch(tab === "Duplicates" ? { tab, duplicates: undefined } : { tab });
          let result: Partial<State>;
          switch (tab) {
            case "Media files":
              result = {
                media:
                  action === "trash"
                    ? await request("trashUnused", { ids: ids || [] }, signal)
                    : action === "restore"
                      ? await request("restoreMediaTrash", {}, signal)
                      : await request("mediaCheck", {}, signal),
              };
              break;
            case "Empty cards":
              result = { empty: await request("emptyCardCheck", {}, signal) };
              break;
            case "Duplicates":
              result = {
                duplicates: {
                  field,
                  query: query.trim(),
                  rows: await request("findDuplicates", { field, query }, signal),
                },
              };
              break;
            case "Database":
              result = { db: await request("repairDatabase", {}, signal) };
              break;
          }
          finished = { ...finished, [tab]: Date.now() };
          patch({ ...result, finished });
        }
        patch({ tab: checks[0] });
      } catch (e) {
        patch({ error: (e as Error).message });
      }
    });
  }
  async function cleanup(ticket: string, keepNotes?: boolean) {
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        if (keepNotes === undefined) {
          await request("undoEmptyCardCleanup", { ticket }, signal);
          patch({ cleanup: { message: "Cleanup undone." } });
        } else {
          const result = await request("deleteEmptyCards", { ticket, keepNotes }, signal);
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
          empty: await request("emptyCardCheck", {}, signal),
          finished: { ...s.finished, "Empty cards": Date.now() },
        });
      } catch (error) {
        patch({ error: (error as Error).message, empty: undefined });
      }
    });
  }
  async function tagDuplicates(undo = false) {
    const report = s.duplicates;
    if (!report?.rows.length) return;
    return execute(async (signal) => {
      patch({ error: "" });
      try {
        if (undo && report.undoTicket) {
          await request("undoTags", { ticket: report.undoTicket }, signal);
          patch({
            duplicates: { ...report, message: "Tag change undone.", undoTicket: undefined },
          });
        } else if (!undo) {
          const noteIds = report.rows.flatMap((row) => row.notes);
          const { changed, undoTicket } = await request(
            "changeTags",
            {
              mode: "add",
              tags: "duplicate",
              noteIds,
            },
            signal,
          );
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
      }
    });
  }
  return {
    s: { ...s, pending, source },
    run,
    cleanup,
    tagDuplicates,
    select: (tab: CheckTab) => patch({ tab, error: "" }),
  };
}
