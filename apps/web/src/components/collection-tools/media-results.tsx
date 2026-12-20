import { LabeledField } from "@orbit/ui/components/labeled-field";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@orbit/ui/components/ui/collapsible";
import { TableHead, TableCell, TableRow } from "@orbit/ui/components/ui/table";
import { CheckPassed } from "./check-passed";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { Badge } from "@orbit/ui/components/ui/badge";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { Button } from "@orbit/ui/button";
import type { MediaCheck } from "@orbit/contracts";
import { fileSize } from "../backups/format";
import { ResultsTable } from "./results-table";
interface MediaResultsProps {
  /** Snapshot used to render the media results. */
  data: MediaCheck;
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
  /** Moves selected files to the trash. */
  trash: (ids: string[]) => void;
  /** Restores the selected item. */
  restore: () => void;
  /** Content displayed above the result toolbar. */
  toolbarHeader?: ReactNode;
}

export function MediaResults({ data, browse, trash, restore, toolbarHeader }: MediaResultsProps) {
  const [selected, select] = useState<string[]>([]);
  const rows = [...data.missing.map((name) => ({ name, id: "", size: null })), ...data.unused];
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {data.missingNotes.length > 0 && (
        <Button variant="outline" onClick={() => browse("nid:" + data.missingNotes.join(","))}>
          Browse affected notes
        </Button>
      )}
      {data.haveTrash && (
        <Button variant="outline" action={restore}>
          Restore media trash
        </Button>
      )}
      {selected.length > 0 && (
        <Button variant="outline" onClick={() => trash(selected)}>
          Trash selected ({selected.length})…
        </Button>
      )}
    </div>
  );
  return (
    <>
      {rows.length ? (
        <ResultsTable
          label="Media issues"
          toolbarHeader={toolbarHeader}
          showTotal={false}
          action={actions}
          rows={rows}
          match={(r) => r.name}
          head={
            <>
              <TableHead>File</TableHead>
              <TableHead>Issue</TableHead>
              <TableHead data-numeric>Size</TableHead>
            </>
          }
          render={(r) => (
            <TableRow
              key={r.name}
              className={r.id && selected.includes(r.id) ? "selected" : undefined}
              data-state={r.id && selected.includes(r.id) ? "selected" : undefined}
            >
              <TableCell title={r.name}>
                {r.id ? (
                  <LabeledField
                    orientation="horizontal"
                    className="w-fit max-w-full flex-row-reverse gap-2"
                    label={<span className="truncate">{r.name}</span>}
                  >
                    {(id) => (
                      <Checkbox
                        id={id}
                        checked={selected.includes(r.id)}
                        onCheckedChange={(checked) =>
                          select(checked ? [...selected, r.id] : selected.filter((x) => x !== r.id))
                        }
                      />
                    )}
                  </LabeledField>
                ) : (
                  r.name
                )}
              </TableCell>
              <TableCell>
                <Badge variant={r.id ? "secondary" : "destructive"}>
                  {r.id ? "Unused" : "Missing"}
                </Badge>
              </TableCell>
              <TableCell data-numeric>{r.size === null ? "—" : fileSize(r.size)}</TableCell>
            </TableRow>
          )}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">{toolbarHeader}</div>
          <CheckPassed action={data.haveTrash ? actions : undefined}>
            {data.retained
              ? "No missing files or files available to trash."
              : "No missing or unused media files found."}
          </CheckPassed>
        </>
      )}
      {data.retained > 0 && (
        <p className="text-sm text-muted-foreground">
          {data.awaitingReplay
            ? "Cleanup is on hold until Orbit finishes receiving an edit. Run the check again after sync."
            : data.scriptedMedia
              ? "Cleanup is on hold. A script or custom filter in a card or saved edit can choose files during review. Orbit can’t tell which files are safe to trash."
              : `Orbit kept ${data.retained === 1 ? "one file" : data.retained + " files"} that Anki marked unused. Card templates, pending edits or recovery may still need them.`}
        </p>
      )}
      <Collapsible className="check-report">
        <CollapsibleTrigger className="group" render={<Button variant="ghost" size="sm" />}>
          <ChevronRight
            className="size-4 transition-transform group-aria-expanded:rotate-90"
            aria-hidden="true"
          />
          Full Anki report
        </CollapsibleTrigger>
        <CollapsibleContent>
          <pre>{data.report}</pre>
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}
