import { SkeletonRows } from "@orbit/ui/components/ui/skeleton";
import { Report } from "../../lib/async-content";
import { searchOptionsTrigger } from "./search-options";
import { useContext, useState } from "react";
import { ScanSearch } from "lucide-react";
import { Button } from "@orbit/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@orbit/ui/components/ui/dialog";
import { FieldError, FieldSet } from "@orbit/ui/components/ui/field";
import { DuplicateResults } from "../collection-tools/duplicate-results";
import { DuplicateSearchForm } from "../collection-tools/duplicate-search-form";
import { useCollectionChecks } from "../collection-tools/use-collection-checks";
import { useDuplicateCriteria } from "../collection-tools/use-duplicate-criteria";
import { WorkspaceLocation } from "../workspace/workspace-path";

interface Props {
  /** Search expression used to select matching records. */
  query: string;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
  /** Reloads the current view after a change. */
  refresh: () => void;
}
export function FindDuplicates({ query, disabled, browse, refresh }: Props) {
  const workspace = useContext(WorkspaceLocation);
  const [open, setOpen] = useState(false);
  if (!workspace) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={<Button variant="ghost" size="sm" />}
        id="find-duplicates"
        data-workspace-command=""
        disabled={disabled}
        aria-label="Find duplicates"
        title="Find duplicates"
      >
        <ScanSearch />
        <span>Duplicates</span>
      </DialogTrigger>
      <DialogContent
        finalFocus={searchOptionsTrigger}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle>Find duplicates</DialogTitle>
          <DialogDescription>Find notes that share the same value in a field.</DialogDescription>
        </DialogHeader>
        <DuplicateCheck
          profile={workspace.profile}
          query={query}
          refresh={refresh}
          browse={(next) => {
            setOpen(false);
            browse(next);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface DuplicateCheckProps extends Pick<Props, "query" | "browse" | "refresh"> {
  /** Profile that owns this collection or request. */
  profile: string;
}

export function DuplicateCheck({ profile, query, browse, refresh }: DuplicateCheckProps) {
  const criteria = useDuplicateCriteria(profile, query);
  const { s, run, tagDuplicates } = useCollectionChecks(undefined, criteria.query);
  const report = s.duplicates;
  return (
    <FieldSet disabled={s.pending} aria-busy={s.pending} className="min-w-0 gap-3">
      <DuplicateSearchForm
        criteria={criteria}
        submit={() => void run("Duplicates", criteria.field)}
      />
      {(s.error || criteria.error) && <FieldError>{s.error || criteria.error}</FieldError>}
      <Report source={s.source} fallback={<SkeletonRows aria-label="Checking notes" rows={2} />}>
        {report && report.field === criteria.field && report.query === criteria.query.trim() && (
          <DuplicateResults
            {...report}
            browse={browse}
            tagDuplicates={async (undo) => {
              await tagDuplicates(undo);
              refresh();
            }}
          />
        )}
      </Report>
    </FieldSet>
  );
}
