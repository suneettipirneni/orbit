import { TableHead, TableCell, TableRow } from "@orbit/ui/components/ui/table";
import { Button } from "@orbit/ui/button";
import type { DuplicateGroup } from "@orbit/contracts";
import { CheckPassed } from "./check-passed";
import { ResultsTable } from "./results-table";
interface DuplicateResultsProps {
  /** Applies or removes the duplicate tag. */
  tagDuplicates: (undo?: boolean) => Promise<void>;
  /** Text to present to the user. */
  message?: string;
  /** Handle used to reverse the last change. */
  undoTicket?: string;
  /** Rows in display order. */
  rows: DuplicateGroup[];
  /** Opens the matching cards in the browser. */
  browse: (query: string) => void;
  /** Field to display or modify. */
  field: string;
  /** Search expression used to select matching records. */
  query: string;
}

export function DuplicateResults({
  rows,
  browse,
  field,
  query,
  tagDuplicates,
  message,
  undoTicket,
}: DuplicateResultsProps) {
  if (!rows.length)
    return (
      <CheckPassed>
        No duplicate values found in {field}
        {query && (
          <>
            {" "}
            for <code>{query}</code>
          </>
        )}
        .
      </CheckPassed>
    );
  return (
    <>
      <ResultsTable
        label="Duplicate groups"
        itemName="group"
        searchable={rows.length > 1}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {message && <span role="status">{message}</span>}
            {undoTicket ? (
              <Button variant="outline" action={() => tagDuplicates(true)}>
                Undo tag change
              </Button>
            ) : (
              <Button
                title="Add the duplicate tag to every note in this report"
                variant="secondary"
                action={() => tagDuplicates()}
              >
                Tag all {rows.reduce((total, row) => total + row.notes.length, 0)} notes
              </Button>
            )}
          </div>
        }
        rows={rows}
        match={(r) => r.value}
        head={
          <>
            <TableHead>{field}</TableHead>
            <TableHead data-numeric>Notes</TableHead>
            <TableHead>
              <span className="sr-only">Actions</span>
            </TableHead>
          </>
        }
        render={(row) => (
          <TableRow key={row.value}>
            <TableCell title={row.value}>{row.value}</TableCell>
            <TableCell data-numeric>{row.notes.length}</TableCell>
            <TableCell>
              <Button variant="ghost" onClick={() => browse("nid:" + row.notes.join(","))}>
                Browse notes
              </Button>
            </TableCell>
          </TableRow>
        )}
      />
    </>
  );
}
