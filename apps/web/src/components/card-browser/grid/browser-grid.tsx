import type { ComponentProps, ReactNode } from "react";
import { Table } from "@orbit/ui/components/ui/table";
import { tableSizing } from "./table-sizing";
import type { ColumnLayout } from "./use-column-layout";

type Column<Key extends string> = { key: Key; width: number; defaultWidth: number };

// Keep the leading controls, column tracks and scroll boundary identical across
// card browsing, patch review and historical changes.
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
}: Omit<ComponentProps<typeof Table>, "onScrollCapture"> & {
  columns: Column<Key>[];
  primary: Key;
  layout: ColumnLayout<Key>;
  loaded: number;
  onScrollCapture?: ComponentProps<"div">["onScrollCapture"];
  description?: ReactNode;
  statusWidth?: number;
}) {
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
