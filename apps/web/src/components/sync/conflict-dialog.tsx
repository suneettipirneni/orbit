// A conflict is an edit that was kept for comparison because applying
// it automatically might overwrite another edit. The dialog displays a
// local comparison. The shared hook sends the entry ID, version and
// choice back for verification. Keep the dialog open as the last entry
// disappears so the user can see the outcome of the action.

import { useState } from "react";
import { describeConflict, useConflicts } from "@orbit/study-sync/react";
import { useSyncStatus } from "@orbit/sync-client/react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { Button } from "@orbit/ui/button";

// The library is also available in browser-only workspaces without
// desktop sync settings. Keep the comparison mounted after the last save.
interface ConflictNoticeProps {
  /** Starting value before any local edits. */
  initial?: number;
}

export function ConflictNotice({ initial = 0 }: ConflictNoticeProps) {
  const unresolved = useSyncStatus((status) =>
    status.lastSync || status.cursor ? status.conflicts : initial,
  );
  const [open, setOpen] = useState(false);
  if (!unresolved && !open) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {unresolved > 0 && (
        <div className="my-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card p-3 text-sm">
          <span role="status">
            {unresolved === 1 ? "One change needs review" : unresolved + " changes need review"}
          </span>
          <DialogTrigger render={<Button variant="outline" size="sm" />}>
            Compare changes
          </DialogTrigger>
        </div>
      )}
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Compare changes</DialogTitle>
          <DialogDescription>
            Choose which version to use on your devices. The original alternatives stay archived.
          </DialogDescription>
        </DialogHeader>
        <Comparisons />
      </DialogContent>
    </Dialog>
  );
}
interface ComparisonsProps {
  /** Identifier of the card in the collection. */
  cardId?: string;
  /** Change counter supplied by the owning window. */
  externalRevision?: number;
}

export function Comparisons({ cardId, externalRevision }: ComparisonsProps) {
  const { data, error, refresh, pending, decide, older, newest } = useConflicts(
    cardId,
    externalRevision,
  );
  return (
    <div className="grid min-w-0 gap-5" aria-busy={pending}>
      {error && (
        <div role="alert">
          {error}{" "}
          <Button variant="outline" onClick={refresh}>
            Refresh
          </Button>
        </div>
      )}
      {!data && !error && <p role="status">Reading saved changes…</p>}
      {data && !data.entries.length && (
        <p role="status">{data.total ? "No older changes." : "All changes reviewed."}</p>
      )}
      {data?.entries.map((entry) => {
        const { title, fields, explanation, sample } = describeConflict(entry);
        return (
          <section key={entry.id} className="grid min-w-0 gap-3 border-t pt-4">
            <h3 className="font-semibold [overflow-wrap:anywhere]">{title}</h3>
            {sample ? (
              <p className="whitespace-pre-wrap rounded-md border p-3 [overflow-wrap:anywhere]">
                {sample}
              </p>
            ) : (
              !fields.length && <p>Changed items · {entry.tables.join(", ")}</p>
            )}
            {fields.map((field, index) => (
              <div className="grid min-w-0 gap-2" key={index}>
                <h4 className="text-xs font-medium">{field.name}</h4>
                {field.base !== null && (
                  <p className="whitespace-pre-wrap text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    Original · {field.base}
                  </p>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  {(["current", "retained"] as const).map((key) => (
                    <div key={key} className="min-w-0 rounded-md border p-3">
                      <p className="mb-1 text-xs font-medium text-muted-foreground">
                        {key === "current" ? "Current" : "Retained"}
                      </p>
                      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {field[key] ?? "Removed"}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">{explanation}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={pending} onClick={() => decide(entry, "keep")}>
                Keep current
              </Button>
              {entry.canRestore && (
                <Button
                  variant="outline"
                  disabled={pending}
                  onClick={() => decide(entry, "restore")}
                >
                  Restore retained
                </Button>
              )}
            </div>
          </section>
        );
      })}
      <div className="flex gap-2">
        {newest && (
          <Button variant="outline" onClick={newest}>
            Newest
          </Button>
        )}
        {older && (
          <Button variant="outline" onClick={older}>
            Older changes
          </Button>
        )}
      </div>
    </div>
  );
}
