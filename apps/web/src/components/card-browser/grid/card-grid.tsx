import { DeckCover } from "@orbit/ui/components/deck-cover";
import { itemColor } from "../../../lib/item-color";
import { useRowDrag } from "../use-row-drag";
import { useCardDeckDrag } from "../card-deck-drag";
import { useRef } from "react";
import { useVirtualRows } from "../use-virtual-rows";
import { VirtualSpacer } from "../virtual-spacer";
import { Badge } from "@orbit/ui/components/ui/badge";
import { Table, TableHead, TableRow, TableCell } from "@orbit/ui/components/ui/table";
import { RowMenuBody } from "../row-menu-body";
import { Button } from "@orbit/ui/button";
import { Checkbox } from "@orbit/ui/components/ui/checkbox";
import type { Rule } from "../filters/expression";
import { DueCell } from "./due-cell";
import { TagCell } from "./tag-cell";
import { tableSizing } from "./table-sizing";
import { BrowserFieldText } from "./browser-field-text";
import { GridHeader } from "./grid-header";
import type { CardGridResults, CardSort, CardSortColumn } from "@orbit/contracts";
import { CardFlag, flagName } from "../card-flag";
import { hasNoteMark, NoteMarkIcon } from "../note-mark";
import { gridValue, valueOf } from "./columns";
import type { useGridOptions } from "./grid-options";
import { useCellRange } from "./use-cell-range";
interface Props {
  extend: (direction: "before" | "after") => void;
  filterBy: (item: Rule) => void;
  result: CardGridResults;
  options: ReturnType<typeof useGridOptions>;
  sort?: CardSort;
  sortBy: (key: CardSortColumn) => void;
  selected?: number;
  checked: Set<number>;
  disabled: boolean;
  checkRow: (index: number, extend: boolean) => void;
  check: (ids: number[], checked: boolean, anchor?: number) => void;
  select: (id: number) => void;
  wide: boolean;
  flagLabels: Record<string, string>;
}
export function CardGrid({
  extend,
  filterBy,
  result,
  options,
  sort,
  sortBy,
  selected,
  checked,
  disabled,
  check,
  checkRow,
  select,
  wide,
  flagLabels,
}: Props) {
  const { rows } = result;
  const deckDrag = useCardDeckDrag();
  const keys = options.columns.map((c) => c.key);
  const showState = keys.includes("state");
  const table = useRef<HTMLTableElement>(null);
  const virtual = useVirtualRows(table, rows, selected, extend, options.reading ? 56 : 32);
  const range = useCellRange(
    rows,
    keys,
    select,
    checkRow,
    table,
    virtual.focus,
    result.page * result.pageSize + rows.length < result.total ? () => extend("after") : undefined,
  );
  const rowDrag = useRowDrag(rows, checked, disabled, check);
  const count = rows.filter((r) => checked.has(r.id)).length;
  const sizing = tableSizing(options.columns, "question", options.layout);
  return (
    <div
      className="table-scroll grid-scroll"
      data-loaded-rows={rows.length}
      style={sizing.scroll}
      onScrollCapture={virtual.scroll}
    >
      <p id="grid-keys" className="sr-only">
        Use arrow keys to move between cells. Hold Shift to extend a range, then copy it. Space
        checks a card. Shift+Space checks or clears rows from the last checkbox, across pages.
        Command+A or Control+A selects all search results. Enter opens the current row. Drag a
        checked card's title onto a sidebar deck to move the checked cards. Move deck in the
        selection toolbar provides the same action with the keyboard.
      </p>
      <Table
        className="browser-table card-grid"
        role="grid"
        ref={table}
        aria-label="Cards"
        aria-describedby="grid-keys"
        aria-multiselectable="true"
        aria-rowcount={result.total + 1}
        aria-colcount={keys.length + 1}
        data-reading={options.reading || undefined}
        data-pinned={options.pinned}
        style={sizing.table}
        onCopy={(e) => {
          if (e.target instanceof HTMLElement && e.target.closest("tbody [data-grid-cell]")) {
            e.clipboardData.setData("text/plain", range.copy());
            e.preventDefault();
          }
        }}
      >
        <colgroup>
          <col style={{ width: 32 }} />
          {options.columns.map((c) => (
            <col key={c.key} style={{ width: sizing.column(c) }} />
          ))}
        </colgroup>
        <GridHeader
          filterBy={filterBy}
          columns={options.columns}
          layout={options.layout}
          pinned={options.pinned}
          sort={sort}
          sortBy={sortBy}
          count={count}
          total={rows.length}
          disabled={disabled}
          checkAll={(value) =>
            check(
              rows.map((row) => row.id),
              value,
            )
          }
        />
        <RowMenuBody>
          <VirtualSpacer height={virtual.top} columns={keys.length + 1} />
          {virtual.items.map((item) => {
            const row = item.index;
            const card = rows[row];
            const selectedForBatch = checked.has(card.id);
            return (
              <TableRow
                ref={virtual.measure}
                data-index={row}
                key={card.id}
                data-browser-row={card.id}
                aria-rowindex={result.page * result.pageSize + row + 2}
                aria-selected={selectedForBatch}
                data-state={selectedForBatch ? "selected" : undefined}
                data-inspected={selected === card.id || undefined}
              >
                <TableCell className="grid-check py-0">
                  <Checkbox
                    tabIndex={-1}
                    aria-label={"Select " + card.question}
                    checked={selectedForBatch}
                    disabled={disabled}
                    onPointerDown={(event) => rowDrag.start(event, row)}
                    onPointerMove={rowDrag.move}
                    onPointerUp={(event) => rowDrag.end(event)}
                    onPointerCancel={(event) => rowDrag.end(event, true)}
                    onLostPointerCapture={(event) => rowDrag.end(event)}
                    onClick={(event) => {
                      if (rowDrag.click()) checkRow(row, event.shiftKey);
                    }}
                  />
                </TableCell>
                {options.columns.map(({ key, numeric }, col) => {
                  const p = { row, col };
                  const active = range.end.row === row && range.end.col === col;
                  const value = valueOf(card, key);
                  const Cell = key === "question" ? TableHead : TableCell;
                  return (
                    <Cell
                      className="h-table-row px-2 py-0"
                      key={key}
                      role="gridcell"
                      data-column={key}
                      dir={
                        key === "noteFld"
                          ? card.appearance?.sortFieldRtl
                            ? "rtl"
                            : "ltr"
                          : undefined
                      }
                      data-numeric={numeric}
                      data-grid-cell=""
                      data-range={range.multiple && range.contains(p)}
                      data-edge={range.multiple && range.contains(p) ? range.edges(p) : undefined}
                      aria-selected={(range.multiple && range.contains(p)) || undefined}
                      scope={key === "question" ? "row" : undefined}
                      tabIndex={key === "question" ? undefined : active ? 0 : -1}
                      title={
                        options.reading && key === "question" && card.answer
                          ? value + "\n" + card.answer
                          : value
                      }
                      onFocus={() => range.focusCell(p)}
                      onKeyDown={(e) => void range.keyDown(e, p)}
                      onPointerDown={(e) => {
                        if (
                          !e.shiftKey &&
                          e.target instanceof Element &&
                          e.target.closest('[draggable="true"]')
                        )
                          return;
                        if (e.button === 0 && e.pointerType === "mouse") {
                          e.preventDefault();
                          range.pointerDown(p, e.shiftKey);
                        }
                      }}
                      onPointerEnter={(e) => range.enter(p, e.buttons)}
                      onClick={() => {
                        if (range.click()) select(card.id);
                      }}
                    >
                      {key === "question" ? (
                        <Button
                          {...deckDrag?.row(card.id, true)}
                          variant="ghost"
                          size="xs"
                          className="w-full justify-start px-0 text-left hover:bg-transparent @max-[645px]:h-auto @max-[645px]:min-h-6 @max-[645px]:py-1"
                          id={"card-" + card.id}
                          aria-pressed={selected === card.id}
                          aria-haspopup={wide ? undefined : "dialog"}
                          tabIndex={active ? 0 : -1}
                          dir="auto"
                          aria-description={
                            [
                              hasNoteMark(card.tags) && "Marked note",
                              options.reading && card.answer,
                            ]
                              .filter(Boolean)
                              .join(". ") || undefined
                          }
                        >
                          {hasNoteMark(card.tags) && <NoteMarkIcon marked />}
                          {card.flag > 0 && (
                            <CardFlag
                              index={card.flag}
                              label={flagName(card.flag, flagLabels) + " flag"}
                            />
                          )}
                          {options.reading ? (
                            <span className="grid min-w-0 flex-1 gap-0.5 text-start">
                              <BrowserFieldText value={value} appearance={card.appearance} title />
                              <span
                                aria-hidden="true"
                                dir="auto"
                                className="row-answer truncate text-caption text-muted-foreground"
                              >
                                {card.answer || "—"}
                              </span>
                            </span>
                          ) : (
                            <BrowserFieldText value={value} appearance={card.appearance} title />
                          )}
                        </Button>
                      ) : key === "noteFld" || key === "answer" ? (
                        <BrowserFieldText value={value} appearance={card.appearance} />
                      ) : key === "deck" ? (
                        <span className="flex items-center gap-1.5">
                          <DeckCover mini tone={itemColor(value)} />
                          <span className="truncate">{value}</span>
                        </span>
                      ) : key === "tags" ? (
                        <TagCell tags={card.tags} />
                      ) : key === "state" ? (
                        card.state === "Suspended" || card.state === "Buried" ? (
                          <Badge className="grid-state" data-state={card.state} variant="secondary">
                            {value}
                          </Badge>
                        ) : (
                          <span className="grid-state" data-state={card.state}>
                            {value}
                          </span>
                        )
                      ) : key === "due" ? (
                        <DueCell card={card} showState={showState} />
                      ) : (
                        gridValue(card, key)
                      )}
                    </Cell>
                  );
                })}
              </TableRow>
            );
          })}
          <VirtualSpacer height={virtual.bottom} columns={keys.length + 1} />
        </RowMenuBody>
      </Table>
    </div>
  );
}
