import type { ReactNode, Ref } from "react";
import {
  Table,
  TableHeader,
  TableHead,
  TableCell,
  TableRow,
  TableBody,
} from "@orbit/ui/components/ui/table";
import { ListFilter } from "lucide-react";
import type { FilteredPreview } from "@orbit/contracts";
import { usePreviewColumns } from "./preview-columns";

interface PreviewTableProps {
  /** Element used to focus the heading. */
  headingRef: Ref<HTMLHeadingElement>;
  /** Controls available for this item. */
  actions: ReactNode;
  /** Result returned for the current preview table. */
  result?: FilteredPreview;
  /** Randomize the order of affected cards. */
  random: boolean;
}

export function PreviewTable({ headingRef, actions, result, random }: PreviewTableProps) {
  const { menu, columns } = usePreviewColumns();
  const width = columns.reduce((sum, col) => sum + col.width, 0);
  return (
    <section className="filter-preview">
      <header>
        <h2 ref={headingRef} tabIndex={-1}>
          Card preview
        </h2>
        {result && (
          <span>
            {result.total.toLocaleString()} eligible {result.total === 1 ? "card" : "cards"}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {result && result.total > 0 && menu}
          {actions}
        </div>
      </header>
      {result?.rows.length ? (
        <Table
          viewport={{
            className: "preview-scroll",
            role: "region",
            "aria-label": "Matching cards",
            tabIndex: 0,
          }}
          style={{ minWidth: columns.length > 3 ? 600 : 240 }}
        >
          <colgroup>
            {columns.map((c) => (
              <col key={c.name} style={{ width: (c.width / width) * 100 + "%" }} />
            ))}
          </colgroup>
          <TableHeader>
            <TableRow>
              {columns.map(({ name: label }) => (
                <TableHead data-numeric={label === "Interval"} key={label}>
                  {label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((row) => (
              <TableRow key={row.id}>
                {columns.map((c) => (
                  <TableCell
                    key={c.name}
                    data-numeric={c.name === "Interval"}
                    title={c.read(row)}
                    className={
                      c.name === "Front" || c.name === "Back"
                        ? "overflow-visible whitespace-normal break-words text-clip align-top"
                        : "align-top"
                    }
                  >
                    {c.read(row) || "—"}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <div className="filter-empty">
          <ListFilter />
          <p>
            {result
              ? "No eligible cards match these filters."
              : "Preview the search to see which cards will be included."}
          </p>
        </div>
      )}
      {result && result.rows.length < result.total && (
        <small>
          Showing {result.rows.length} of {result.total.toLocaleString()} eligible cards.
        </small>
      )}
      {!result && <small>Suspended, buried and other filtered cards are excluded.</small>}
      {!!result?.rows.length && random && (
        <small>Random order is sampled again when you build.</small>
      )}
    </section>
  );
}
