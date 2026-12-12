import { TableHead, TableCell, TableRow } from "@orbit/ui/components/ui/table";
import { Button } from "@orbit/ui/button";
import type { DuplicateGroup } from "@orbit/contracts";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { ResultsTable } from "./results-table";
export function DuplicateResults({
  rows,
  browse,
  field,
  query,
  tagDuplicates,
  message,
  undoTicket,
}: {
  tagDuplicates: (undo?: boolean) => Promise<void>;
  message?: string;
  undoTicket?: string;
  rows: DuplicateGroup[];
  browse: (query: string) => void;
  field: string;
  query: string;
}) {
  if (!rows.length)
    return (
      <ResultMessage>
        No duplicate values found in {field}
        {query && (
          <>
            {" "}
            for <code>{query}</code>
          </>
        )}
        .
      </ResultMessage>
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
              <Button variant="outline" onClick={() => void tagDuplicates(true)}>
                Undo tag change
              </Button>
            ) : (
              <Button
                title="Add the duplicate tag to every note in this report"
                variant="secondary"
                onClick={() => void tagDuplicates()}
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
