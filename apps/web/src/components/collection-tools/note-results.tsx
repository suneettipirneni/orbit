import { TableHead, TableCell, TableRow } from "@orbit/ui/components/ui/table";
import { CheckPassed } from "./check-passed";
import type { ReactNode } from "react";
import { Button } from "@orbit/ui/button";
import type { EmptyCardGroup } from "@orbit/contracts";
import { ResultsTable } from "./results-table";
interface EmptyResultsProps {
  /** Rows in display order. */
  rows: EmptyCardGroup[];
  /** Primary action offered to the user. */
  action: ReactNode;
  /** Opens the matching cards in the browser. */
  browse: (query: string, mode: "notes" | "cards") => void;
}

export function EmptyResults({ rows, browse, action }: EmptyResultsProps) {
  if (!rows.length) return <CheckPassed>No empty cards found.</CheckPassed>;
  return (
    <ResultsTable
      label="Notes with empty cards"
      itemName="note"
      action={action}
      rows={rows}
      match={(r) => [r.title, r.noteId, r.noteType, ...r.templates].join(" ")}
      head={
        <>
          <TableHead>Note</TableHead>
          <TableHead className="empty-templates">Card templates</TableHead>
          <TableHead data-numeric>Empty cards</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </>
      }
      render={(row) => (
        <TableRow key={row.noteId}>
          <TableCell title={row.title || String(row.noteId)}>
            <Button
              variant="ghost"
              className="empty-note-title"
              onClick={() => browse("nid:" + row.noteId, "notes")}
            >
              {row.title || "Note " + row.noteId}
            </Button>
            <small className="block truncate text-caption text-muted-foreground">
              {row.noteType}
              <span className="empty-template-summary"> · {row.templates.join(", ")}</span>
            </small>
          </TableCell>
          <TableCell className="empty-templates" title={row.templates.join(", ")}>
            {row.templates.join(", ")}
          </TableCell>
          <TableCell data-numeric>
            {row.cards.length} of {row.totalCards}
            {row.allEmpty ? " · all cards" : ""}
          </TableCell>
          <TableCell>
            <Button variant="ghost" onClick={() => browse("cid:" + row.cards.join(","), "cards")}>
              Browse cards
            </Button>
          </TableCell>
        </TableRow>
      )}
    />
  );
}
