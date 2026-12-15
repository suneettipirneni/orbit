import { useRowDrag } from "./use-row-drag";
import { useCardDeckDrag } from "./card-deck-drag";
import { memo, useLayoutEffect, useRef, type RefObject } from "react";
import { useVirtualRows } from "./use-virtual-rows";
import { VirtualSpacer } from "./virtual-spacer";
import { Table, TableHeader, TableHead, TableRow, TableCell } from "@orbit/ui/components/ui/table";
import { BrowserFieldText } from "./grid/browser-field-text";
import { ColumnHeader } from "./grid/column-header";
import { tableSizing } from "./grid/table-sizing";
import { RowMenuBody } from "./row-menu-body";
import { Button } from "@orbit/ui/button";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import { PageCheckbox } from "./page-checkbox";
import { TagCell } from "./grid/tag-cell";
import { NoteMarkIcon, hasNoteMark } from "./note-mark";
import type { useNoteGridOptions } from "./grid/grid-options";
import { ArrowDown, ArrowUp } from "lucide-react";
import { noteValue } from "./grid/note-columns";
import {
  noteSortColumns,
  type NoteColumnKey,
  type NoteGridResults,
  type NoteSortColumn,
  type CardSort,
} from "@orbit/contracts";
const sortable = new Set<NoteColumnKey>(noteSortColumns);
function canSort(key: NoteColumnKey): key is NoteSortColumn {
  return sortable.has(key);
}
export function NoteTable({
  extend,
  result,
  options,
  sort,
  sortBy,
  selected,
  wide,
  select,
  checked,
  check,
  checkRow,
  disabled,
}: {
  extend: (direction: "before" | "after") => void;
  result: NoteGridResults;
  options: ReturnType<typeof useNoteGridOptions>;
  sort?: CardSort;
  sortBy: (key: NoteSortColumn) => void;
  checked: Set<number>;
  checkRow: (index: number, extend: boolean) => void;
  check: (ids: number[], value: boolean, anchor?: number) => void;
  disabled: boolean;
  selected?: number;
  wide: boolean;
  select: (id: number) => void;
}) {
  const { columns, layout } = options;
  const sizing = tableSizing(columns, "noteFld", layout);
  const rowDrag = useRowDrag(result.rows, checked, disabled, check);
  const deckDrag = useCardDeckDrag();
  const table = useRef<HTMLTableElement>(null);
  const virtual = useVirtualRows(table, result.rows, selected, extend, sort);
  const events = useRef({ rowDrag, deckDrag, checkRow, select });
  useLayoutEffect(() => {
    events.current = { rowDrag, deckDrag, checkRow, select };
  });
  const count = result.rows.filter((row) => checked.has(row.id)).length;
  return (
    <div
      className="table-scroll notes-table-scroll"
      data-loaded-rows={result.rows.length}
      onScrollCapture={virtual.scroll}
    >
      <Table
        ref={table}
        className="browser-table select-none"
        aria-label="Notes"
        aria-description="Drag up or down to check or clear rows."
        style={sizing.table}
      >
        <colgroup>
          <col style={{ width: 32 }} />
          {columns.map((c) => (
            <col key={c.key} style={{ width: sizing.column(c) }} />
          ))}
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="batch-check-cell h-8">
              <PageCheckbox
                label="Select loaded notes"
                disabled={disabled}
                count={count}
                total={result.rows.length}
                check={(value) =>
                  check(
                    result.rows.map((row) => row.id),
                    value,
                  )
                }
              />
            </TableHead>
            {columns.map(({ key, label, numeric, width }) => {
              const order = sort?.column === key ? sort.direction : undefined;
              return (
                <ColumnHeader
                  key={key}
                  keys={columns.map((c) => c.key)}
                  layout={layout}
                  column={key}
                  label={label}
                  width={width}
                  className="h-8 px-2"
                  data-numeric={numeric}
                  aria-sort={
                    order === "asc" ? "ascending" : order === "desc" ? "descending" : undefined
                  }
                >
                  {canSort(key) ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      className={numeric ? "w-full justify-end px-0" : "w-full justify-start px-0"}
                      aria-label={"Sort by " + label.toLowerCase()}
                      onClick={() => sortBy(key)}
                    >
                      {numeric && order && (order === "asc" ? <ArrowUp /> : <ArrowDown />)}
                      <span className="truncate">{label}</span>
                      {!numeric && order && (order === "asc" ? <ArrowUp /> : <ArrowDown />)}
                    </Button>
                  ) : (
                    <span className="text-caption font-medium text-muted-foreground">{label}</span>
                  )}
                </ColumnHeader>
              );
            })}
          </TableRow>
        </TableHeader>
        <RowMenuBody>
          <VirtualSpacer height={virtual.top} columns={columns.length + 1} />
          {virtual.items.map((item) => {
            const index = item.index;
            const row = result.rows[index];
            return (
              <NoteRow
                key={row.id}
                index={index}
                row={row}
                measure={virtual.measure}
                inspected={selected === row.id}
                checked={checked.has(row.id)}
                columns={columns}
                wide={wide}
                disabled={disabled}
                events={events}
                draggable={deckDrag?.row(row.id).draggable}
              />
            );
          })}
          <VirtualSpacer height={virtual.bottom} columns={columns.length + 1} />
        </RowMenuBody>
      </Table>
    </div>
  );
}

const NoteRow = memo(function NoteRow({
  index,
  row,
  measure,
  inspected,
  checked,
  columns,
  wide,
  disabled,
  events,
  draggable,
}: {
  index: number;
  row: NoteGridResults["rows"][number];
  measure: ReturnType<typeof useVirtualRows>["measure"];
  inspected: boolean;
  checked: boolean;
  columns: ReturnType<typeof useNoteGridOptions>["columns"];
  wide: boolean;
  disabled: boolean;
  draggable?: boolean;
  events: RefObject<{
    select: (id: number) => void;
    checkRow: (index: number, extend: boolean) => void;
    rowDrag: ReturnType<typeof useRowDrag>;
    deckDrag: ReturnType<typeof useCardDeckDrag>;
  }>;
}) {
  return (
    <TableRow
      ref={measure}
      data-index={index}
      data-browser-row={row.id}
      data-state={checked ? "selected" : undefined}
      data-inspected={inspected || undefined}
      onPointerDown={(event) => {
        if (event.target instanceof Element && event.target.closest("[data-column]"))
          events.current.rowDrag.start(event, index);
      }}
      onClick={(event) => {
        if (events.current.rowDrag.click(event.detail)) events.current.select(row.id);
      }}
    >
      <TableCell className="batch-check-cell py-0" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          aria-label={"Select " + row.title}
          disabled={disabled}
          checked={checked}
          onPointerDown={(event) => events.current.rowDrag.start(event, index, true)}
          onClick={(event) => {
            if (events.current.rowDrag.click(event.detail))
              events.current.checkRow(index, event.shiftKey);
          }}
        />
      </TableCell>
      {columns.map(({ key, numeric }) => {
        if (key === "noteFld")
          return (
            <TableHead className="h-table-row px-2 py-0" key={key} data-column={key} scope="row">
              <Button
                draggable={draggable}
                onDragStart={(e) => {
                  if (events.current.rowDrag.active()) e.preventDefault();
                  else events.current.deckDrag?.row(row.id).onDragStart(e);
                }}
                onDragEnd={() => events.current.deckDrag?.row(row.id).onDragEnd()}
                title={row.title}
                variant="ghost"
                size="xs"
                className="w-full justify-start px-0 text-left hover:bg-transparent @max-[645px]:h-auto @max-[645px]:min-h-6 @max-[645px]:py-1"
                id={"note-" + row.id}
                aria-pressed={inspected}
                aria-haspopup={wide ? undefined : "dialog"}
                dir={row.appearance?.sortFieldRtl ? "rtl" : "ltr"}
                onKeyDown={(event) => {
                  if (event.key !== " " || !event.shiftKey) return;
                  event.preventDefault();
                  if (!event.repeat) events.current.checkRow(index, true);
                }}
                aria-description={hasNoteMark(row.tags) ? "Marked note" : undefined}
              >
                {hasNoteMark(row.tags) && <NoteMarkIcon marked />}
                <BrowserFieldText value={row.title} appearance={row.appearance} title />
              </Button>
            </TableHead>
          );
        const value = noteValue(row, key);
        return (
          <TableCell
            className="px-2 py-0"
            key={key}
            data-column={key}
            data-numeric={numeric}
            title={value}
          >
            {key === "tags" ? (
              <TagCell tags={row.tags} />
            ) : key === "question" || key === "answer" ? (
              <BrowserFieldText value={value} appearance={row.appearance} />
            ) : (
              value
            )}
          </TableCell>
        );
      })}
    </TableRow>
  );
});
