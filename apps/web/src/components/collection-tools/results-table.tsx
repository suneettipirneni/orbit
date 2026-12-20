import { Pagination, PaginationContent, PaginationItem } from "@orbit/ui/components/ui/pagination";
import { ResultMessage } from "@orbit/ui/components/result-message";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@orbit/ui/components/ui/input-group";
import { countLabel } from "./count-label";
import { Table, TableHeader, TableRow, TableBody } from "@orbit/ui/components/ui/table";
import { useState } from "react";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { Button } from "@orbit/ui/button";
import type { ReactNode } from "react";

interface ResultsTableProps<T> {
  /** Rows in display order. */
  rows: T[];
  /** Extracts searchable text from a result row. */
  match: (row: T) => string;
  /** Header content above the result rows. */
  head: ReactNode;
  /** Produces the content for the supplied data. */
  render: (row: T) => ReactNode;
  /** Human-readable text identifying this control. */
  label: string;
  /** Primary action offered to the user. */
  action?: ReactNode;
  /** Content displayed above the result toolbar. */
  toolbarHeader?: ReactNode;
  /** Name to display for the selected entry. */
  itemName?: string;
  /** Whether this list can be filtered by typing. */
  searchable?: boolean;
  /** Show total in the results table. */
  showTotal?: boolean;
}

export function ResultsTable<T>({
  rows,
  match,
  head,
  render,
  label,
  action,
  toolbarHeader,
  itemName = "result",
  searchable = true,
  showTotal = true,
}: ResultsTableProps<T>) {
  const [query, setQuery] = useState(""),
    [offset, setOffset] = useState(0);
  const filtered =
    searchable && query
      ? rows.filter((r) => match(r).toLowerCase().includes(query.trim().toLowerCase()))
      : rows;
  const start = Math.min(offset, Math.max(0, Math.floor((filtered.length - 1) / 50) * 50));
  return (
    <>
      <div className="check-list-tools">
        {toolbarHeader}
        {searchable && (
          <InputGroup className={toolbarHeader ? "order-2 w-44 max-w-full" : "w-52 max-w-full"}>
            <InputGroupInput
              type="search"
              aria-label={"Search " + label}
              placeholder="Search results"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setOffset(0);
              }}
            />
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
          </InputGroup>
        )}
        <span
          className={
            toolbarHeader
              ? "order-4 text-caption text-muted-foreground"
              : "mr-auto text-caption text-muted-foreground"
          }
        >
          {(showTotal || filtered.length < rows.length) && (
            <>
              {filtered.length < rows.length && `${filtered.length.toLocaleString()} of `}
              {countLabel(rows.length, itemName)}
            </>
          )}
        </span>
        <div className={toolbarHeader ? "order-5" : undefined}>{action}</div>
      </div>
      {filtered.length ? (
        <>
          <div className="table-scroll">
            <Table className="check-table" aria-label={label}>
              <TableHeader>
                <TableRow>{head}</TableRow>
              </TableHeader>
              <TableBody>{filtered.slice(start, start + 50).map(render)}</TableBody>
            </Table>
          </div>
          {filtered.length > 50 && (
            <Pagination className="items-center justify-end gap-2" aria-label="Result pages">
              <span>
                {start + 1}–{Math.min(start + 50, filtered.length)} of {filtered.length}
              </span>
              <PaginationContent>
                <PaginationItem>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label="Previous page"
                    disabled={!start}
                    onClick={() => setOffset(start - 50)}
                  >
                    <ChevronLeft />
                  </Button>
                </PaginationItem>
                <PaginationItem>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label="Next page"
                    disabled={start + 50 >= filtered.length}
                    onClick={() => setOffset(start + 50)}
                  >
                    <ChevronRight />
                  </Button>
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </>
      ) : (
        <ResultMessage>No matching results.</ResultMessage>
      )}
    </>
  );
}
