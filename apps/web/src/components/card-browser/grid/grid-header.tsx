import { TableHeader, TableHead, TableRow } from "@orbit/ui/components/ui/table";
import { ColumnHeader } from "./column-header";
import type { ColumnLayout } from "./use-column-layout";
import { ColumnSort } from "./column-sort";
import { PageCheckbox } from "../page-checkbox";
import { FieldFilter } from "../filters/field-filter";
import type { Rule, Field } from "../filters/expression";
import type { ColumnKey } from "./columns";
import { Pin } from "lucide-react";
import type { CardSort, CardSortColumn } from "@orbit/contracts";
import type { columns as availableColumns } from "./columns";
const filterFields: Partial<Record<ColumnKey, Field>> = {
  deck: "deck",
  noteType: "note",
  tags: "tag",
  state: "state",
  template: "card",
  intervalDays: "ivl",
  reviews: "reps",
  lapses: "lapses",
};
interface Props {
  /** Review state for the current selection. */
  review?: boolean;
  /** Narrows the results to matching items. */
  filterBy?: (item: Rule) => void;
  /** Column definitions in display order. */
  columns: typeof availableColumns;
  /** Arrangement of fields and templates. */
  layout: ColumnLayout;
  /** Whether the item is pinned for quick access. */
  pinned: boolean;
  /** Ordering applied to the result set. */
  sort?: CardSort;
  /** Changes the ordering of the result rows. */
  sortBy: (column: CardSortColumn) => void;
  /** Number of items represented by this entry. */
  count: number;
  /** Total number of matching items. */
  total: number;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Runs every available check. */
  checkAll: (checked: boolean) => void;
}
export function GridHeader({
  review,
  filterBy,
  columns,
  layout,
  pinned,
  sort,
  sortBy,
  count,
  total,
  disabled,
  checkAll,
}: Props) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead scope="col" className="grid-check h-8">
          <PageCheckbox
            label="Select loaded cards"
            disabled={disabled}
            count={count}
            total={total}
            check={checkAll}
          />
        </TableHead>
        {review && (
          <TableHead scope="col" className="h-8 px-2">
            Change
          </TableHead>
        )}
        {columns.map(({ key, label, numeric, width }) => {
          const order = sort?.column === key ? sort.direction : undefined;
          const field = filterFields[key];
          const sortable = key !== "question" && key !== "answer" && key !== "state";
          return (
            <ColumnHeader
              key={key}
              keys={columns.map((c) => c.key)}
              layout={layout}
              column={key}
              label={label}
              width={width}
              className={numeric ? "h-8 pl-1 pr-2" : "h-8 px-2"}
              data-numeric={numeric}
              aria-sort={order ? (order === "asc" ? "ascending" : "descending") : undefined}
            >
              <div className="column-heading">
                {sortable ? (
                  <ColumnSort label={label} order={order} onSort={() => sortBy(key)} />
                ) : (
                  <span className="min-w-0">
                    <span className="truncate">{label}</span>
                    {key === "question" && pinned && (
                      <Pin
                        aria-label="Pinned column"
                        className="size-3 shrink-0 text-muted-foreground"
                      />
                    )}
                  </span>
                )}
                {field && filterBy && <FieldFilter field={field} column={label} apply={filterBy} />}
              </div>
            </ColumnHeader>
          );
        })}
      </TableRow>
    </TableHeader>
  );
}
