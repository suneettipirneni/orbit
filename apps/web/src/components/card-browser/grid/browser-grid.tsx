import type { ComponentProps, ReactNode } from "react";
import { Table } from "@orbit/ui/components/ui/table";
import { tableSizing } from "./table-sizing";
import type { ColumnLayout } from "./use-column-layout";

type Column<Key extends string> = { key: Key; width: number; defaultWidth: number };

// Keep the leading controls, column tracks and scroll boundary identical across
// card browsing, patch review and historical changes.
interface BrowserGridProps<Key extends string> extends Omit<
  ComponentProps<typeof Table>,
  "onScrollCapture"
> {
  /** Columns included in this browser grid. */
  columns: Column<Key>[];
  /** Key of the primary selection. */
  primary: Key;
  /** Arrangement of fields and templates. */
  layout: ColumnLayout<Key>;
  /** Whether the requested data is available. */
  loaded: number;
  /** Observes scrolling during event capture. */
  onScrollCapture?: ComponentProps<"div">["onScrollCapture"];
  /** Supporting text that explains the choice. */
  description?: ReactNode;
  /** Width reserved for the status column. */
  statusWidth?: number;
}

export function BrowserGrid<Key extends string>({
  columns,
  primary,
  layout,
  loaded,
  onScrollCapture,
  description,
  statusWidth,
  children,
  className,
  ...props
}: BrowserGridProps<Key>) {
  const sizing = tableSizing(columns, primary, layout);
  return (
    <div
      className="table-scroll grid-scroll"
      data-loaded-rows={loaded}
      style={sizing.scroll}
      onScrollCapture={onScrollCapture}
    >
      {description}
      <Table
        {...props}
        className={`browser-table card-grid ${className ?? ""}`}
        style={
          statusWidth
            ? { ...sizing.table, minWidth: `calc(${sizing.table.minWidth} + ${statusWidth}px)` }
            : sizing.table
        }
      >
        <colgroup>
          <col style={{ width: 32 }} />
          {statusWidth && <col style={{ width: statusWidth }} />}
          {columns.map((column) => (
            <col
              key={column.key}
              data-grid-column={column.key}
              style={{ width: sizing.column(column) }}
            />
          ))}
        </colgroup>
        {children}
      </Table>
    </div>
  );
}
