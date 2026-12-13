import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@orbit/ui/button";
import {
  TableBody,
  TableHeader,
  TableHead,
  TableRow,
  TableCell,
} from "@orbit/ui/components/ui/table";
import { ChangeTimeline } from "./change-history";
import { type Comparison, type TimeRow } from "@orbit/contracts";
import { ArrowRight, Folder, ChevronRight } from "lucide-react";
import { ChangeKind, renderChangePreview, ChangeDetails, describe } from "./change-values";
import { BrowserGrid } from "../card-browser/grid/browser-grid";
import { BrowserFieldText } from "../card-browser/grid/browser-field-text";
import { ColumnHeader } from "../card-browser/grid/column-header";
import { useColumnLayout } from "../card-browser/grid/use-column-layout";
import { when, clock } from "./timeline";
const columns = [
  { key: "item", label: "Item", width: 300 },
  { key: "change", label: "Change", width: 154 },
  { key: "values", label: "Before and after", width: 260 },
  { key: "time", label: "Time", width: 164 },
] as const;
type Key = (typeof columns)[number]["key"];
type Props = {
  rows: TimeRow[];
  singleDay: boolean;
  browse: (ids: number[]) => void;
  pending: boolean;
  comparison: Comparison;
};

export function ChangesGrid({ rows, singleDay, browse, pending, comparison }: Props) {
  const grid = useRef<HTMLDivElement>(null);
  const [span, setSpan] = useState(columns.length + 1);
  // Hidden columns collapse at compact widths. A fixed colspan would add
  // phantom tracks to the table whenever the inspector opens.
  useLayoutEffect(() => {
    const root = grid.current!;
    function measure() {
      setSpan(
        Array.from(root.querySelectorAll("thead th")).filter((th) => th.getClientRects().length > 0)
          .length,
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const layout = useColumnLayout<Key>(
    "orbit.time-machine.columns",
    columns.map((c) => c.key),
    "item",
  );
  const visible = columns
    .map((c) => ({ ...c, defaultWidth: c.width, width: layout.widths[c.key] ?? c.width }))
    .sort((a, b) => layout.order.indexOf(a.key) - layout.order.indexOf(b.key));
  const keys = visible.map((c) => c.key);
  return (
    <div className="tm-grid" ref={grid}>
      <BrowserGrid
        columns={visible}
        primary="item"
        layout={layout}
        loaded={rows.length}
        aria-label="Recorded changes"
        aria-busy={pending}
        key={JSON.stringify(comparison)}
      >
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="grid-check">
              <span className="sr-only">Details</span>
            </TableHead>
            {visible.map((c) => (
              <ColumnHeader
                key={c.key}
                column={c.key}
                label={c.label}
                width={c.width}
                layout={layout}
                keys={keys}
                data-numeric={c.key === "time"}
                className="px-2"
              >
                <div className="column-heading">
                  <span className="min-w-0">
                    <span className="truncate">{c.label}</span>
                  </span>
                </div>
              </ColumnHeader>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody inert={pending}>
          {rows.map((row, i) => (
            <ChangeRow
              key={i}
              span={span}
              comparison={comparison}
              row={row}
              browse={browse}
              singleDay={singleDay}
              keys={keys}
            />
          ))}
        </TableBody>
      </BrowserGrid>
    </div>
  );
}

function ChangeRow({
  row,
  browse,
  singleDay,
  keys,
  span,
  comparison,
}: Pick<Props, "browse" | "singleDay" | "comparison"> & {
  row: TimeRow;
  keys: Key[];
  span: number;
}) {
  const id = useId();
  const [expanded, toggle] = useState(false);
  const name = describe(row);
  const values = useMemo(() => renderChangePreview(row), [row]);
  const time = (
    <time
      title={when(row.time)}
      className="text-right text-caption whitespace-nowrap text-muted-foreground tabular-nums"
    >
      {singleDay ? clock.format(row.time) : when(row.time)}
    </time>
  );
  const cells = {
    item: (
      <>
        <BrowserFieldText title value={row.title} />
        <span className="tm-secondary">{values}</span>
      </>
    ),
    change: (
      <>
        <ChangeKind row={row} />
        <span className="tm-secondary">{time}</span>
      </>
    ),
    values,
    time,
  };
  return (
    <>
      <TableRow
        className="tm-entry"
        data-inspected={expanded || undefined}
        onClick={() => toggle(!expanded)}
      >
        <TableCell className="grid-check py-0" data-grid-cell="">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={name + " · " + row.title}
            aria-expanded={expanded}
            aria-controls={expanded ? id : undefined}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                e.preventDefault();
                toggle(e.key === "ArrowRight");
              } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const buttons = e.currentTarget
                  .closest("tbody")!
                  .querySelectorAll<HTMLButtonElement>(".tm-entry button");
                buttons[
                  Array.from(buttons).indexOf(e.currentTarget) + (e.key === "ArrowUp" ? -1 : 1)
                ]?.focus();
              }
            }}
          >
            <ChevronRight className="tm-chevron" />
          </Button>
        </TableCell>
        {keys.map((key) => {
          const Cell = key === "item" ? TableHead : TableCell;
          return (
            <Cell
              key={key}
              scope={key === "item" ? "row" : undefined}
              data-column={key}
              data-numeric={key === "time"}
              className="h-table-row px-2 py-0"
              title={
                key === "item"
                  ? row.title
                  : key === "values"
                    ? row.before + " → " + row.after
                    : undefined
              }
            >
              {cells[key]}
            </Cell>
          );
        })}
      </TableRow>
      {expanded && (
        <TableRow id={id}>
          <TableCell className="tm-detail-cell" colSpan={span}>
            <div className="tm-inspector text-control">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground text-caption">
                {row.deck && (
                  <>
                    <Folder className="size-3.5" />
                    <span className="wrap-anywhere">{row.deck}</span>
                    <span>·</span>
                  </>
                )}
                <span>
                  {row.steps > 1 ? row.steps + " events · Last via " : ""}
                  {row.origin}
                </span>
                {row.id && (
                  <Button
                    className="ml-auto"
                    variant="link"
                    size="sm"
                    onClick={() => browse([row.id!])}
                  >
                    Open card <ArrowRight />
                  </Button>
                )}
              </div>
              <ChangeDetails row={row} />
              {comparison.mode === "changes" && (row.steps > 1 || row.cardSteps > 1) && (
                <ChangeTimeline row={row} comparison={comparison} singleDay={singleDay} />
              )}
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
