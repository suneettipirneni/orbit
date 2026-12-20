import { Report } from "../../lib/async-content";
import { OperationStatus } from "@orbit/ui/components/operation-status";
import { ScreenTitle } from "@orbit/ui/components/screen-title";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import { WorkspacePath } from "../workspace/workspace-path";
import { CheckResults } from "./check-results";
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogHeader,
  DialogDescription,
  DialogFooter,
} from "@orbit/ui/components/ui/dialog";
import type { MediaCheck } from "@orbit/contracts";
import { useState } from "react";
import { Button } from "@orbit/ui/button";
import { useDuplicateCriteria } from "./use-duplicate-criteria";
import { DuplicateSearchForm } from "./duplicate-search-form";
import { MediaResults } from "./media-results";
import { DuplicateResults } from "./duplicate-results";
import { EmptyResults } from "./note-results";
import { EmptyCleanupDialog } from "./empty-cleanup-dialog";
import { CheckSummary } from "./check-summary";
import { CheckActions } from "./check-actions";
import { useCollectionChecks, type CheckTab } from "./use-collection-checks";
interface CollectionToolsProps {
  /** Media supplied when the view opens. */
  initialMedia?: MediaCheck;
  /** Profile that owns this collection or request. */
  profile: string;
  /** Opens the matching cards in the browser. */
  browse: (query: string, mode: "notes" | "cards") => void;
}

export function CollectionTools({ initialMedia, profile, browse }: CollectionToolsProps) {
  const criteria = useDuplicateCriteria(profile);
  const { field, query, error } = criteria;
  const [confirmation, confirm] = useState<"database" | string[]>();
  const { s, run, select, cleanup, tagDuplicates } = useCollectionChecks(initialMedia, query);
  const undoTicket = s.cleanup?.undoTicket;
  function check(tab: CheckTab) {
    if (tab === "Database") confirm("database");
    else void run(tab, field);
  }
  const counts = [
    s.media ? s.media.missing.length + s.media.unused.length : undefined,
    s.empty?.rows.reduce((sum, r) => sum + r.cards.length, 0),
    s.duplicates?.rows.length,
    s.db?.repairs.length,
  ];
  return (
    <div className="content collection-tools @container">
      <WorkspacePath title="Collection tools">
        <Button disabled={s.pending || !field} action={() => run("all", field)}>
          Run checks
        </Button>
      </WorkspacePath>
      <header className="sr-only">
        <ScreenTitle>Collection health</ScreenTitle>
      </header>
      <FieldSet className="mt-4 min-w-0 max-w-none" disabled={s.pending} aria-busy={s.pending}>
        <CheckResults tab={s.tab} counts={counts} select={select}>
          {s.tab === "Duplicates" ? (
            <section aria-label="Duplicates check" className="grid gap-2">
              <CheckSummary
                description="Find notes that share the same value in a field."
                checked={s.finished.Duplicates}
              />
              <DuplicateSearchForm criteria={criteria} submit={() => check("Duplicates")} />
            </section>
          ) : s.tab === "Media files" && s.media && !s.pending ? null : (
            <CheckActions
              tab={s.tab}
              pending={s.pending}
              run={check}
              checked={s.finished[s.tab]}
              count={
                s.tab === "Media files"
                  ? counts[0]
                  : s.tab === "Empty cards"
                    ? counts[1]
                    : counts[3]
              }
            />
          )}
          {(error || s.error) && <FieldError>{s.error || error}</FieldError>}
          <Report
            source={s.source}
            fallback={
              <OperationStatus
                title={`Checking ${s.tab.toLowerCase()}`}
                description="Results will appear here when this operation finishes."
              />
            }
          >
            {s.tab === "Media files" && s.media ? (
              <MediaResults
                key={s.media.checked}
                toolbarHeader={
                  <CheckActions
                    inline
                    tab="Media files"
                    run={check}
                    checked={s.finished["Media files"]}
                    count={counts[0]}
                  />
                }
                data={s.media}
                browse={(query) => browse(query, "notes")}
                trash={confirm}
                restore={() => run("Media files", field, "restore")}
              />
            ) : s.tab === "Empty cards" && s.empty ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {s.cleanup && (
                    <p role="status" className="text-control">
                      {s.cleanup.message}
                    </p>
                  )}
                  {undoTicket && (
                    <Button variant="outline" action={() => cleanup(undoTicket)}>
                      Undo cleanup
                    </Button>
                  )}
                </div>
                <EmptyResults
                  rows={s.empty.rows}
                  browse={browse}
                  action={<EmptyCleanupDialog report={s.empty} remove={cleanup} />}
                />
              </>
            ) : s.tab === "Duplicates" &&
              s.duplicates?.field === field &&
              s.duplicates.query === query.trim() ? (
              <DuplicateResults
                {...s.duplicates}
                tagDuplicates={tagDuplicates}
                browse={(query) => browse(query, "notes")}
              />
            ) : s.tab === "Database" && s.db ? (
              <section className="database-report">
                <h2>{s.db.repairs.length ? "Repairs reported" : "No database issues found"}</h2>
                {s.db.repairs.map((r, i) => (
                  <p key={i}>{r}</p>
                ))}
                <p>{s.db.summary}</p>
              </section>
            ) : null}
          </Report>
        </CheckResults>
      </FieldSet>
      {confirmation && (
        <Dialog
          open
          disablePointerDismissal
          onOpenChange={(open) => {
            if (open) return;
            confirm(undefined);
          }}
        >
          <DialogContent showCloseButton={false} aria-labelledby="maintenance-confirm-title">
            <DialogHeader>
              <DialogTitle id="maintenance-confirm-title">
                {confirmation === "database"
                  ? "Check and repair database?"
                  : "Move selected files to trash?"}
              </DialogTitle>
              <DialogDescription>
                {confirmation === "database"
                  ? "Anki will back up this profile, repair database inconsistencies and rebuild its caches."
                  : `Orbit will recheck the ${confirmation.length} selected files before moving them to Anki’s media trash.`}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button autoFocus variant="outline" onClick={() => confirm(undefined)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  if (confirmation === "database") void run("Database", field);
                  else void run("Media files", field, "trash", confirmation);
                  confirm(undefined);
                }}
              >
                {confirmation === "database" ? "Back up and repair" : "Move to trash"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
