import { useCommittedRef } from "@orbit/react-hooks";
import { DeckMark } from "../../deck-library/deck-mark";
import { DeckPath } from "../../deck-library/deck-path";
import { useRowDrag } from "../use-row-drag";
import { useCardDeckDrag } from "../card-deck-drag";
import { useId, type ReactNode, useRef, type RefObject } from "react";
import { useVirtualRows } from "../use-virtual-rows";
import { VirtualSpacer } from "../virtual-spacer";
import { Badge } from "@orbit/ui/components/ui/badge";
import { TableBody, TableHead, TableRow, TableCell } from "@orbit/ui/components/ui/table";
import { RowMenuBody } from "../row-menu-body";
import { GridTitleButton } from "@orbit/ui/components/ui/button";
import { RowCheckbox } from "@orbit/ui/components/ui/checkbox";
import type { Rule } from "../filters/expression";
import { DueCell } from "./due-cell";
import { TagCell } from "./tag-cell";
import { BrowserGrid } from "./browser-grid";
import { BrowserFieldText } from "./browser-field-text";
import { GridHeader } from "./grid-header";
import type { CardGridResults, CardSort, CardSortColumn } from "@orbit/contracts";
import { CardFlag, flagName } from "../card-flag";
import { hasNoteMark, NoteMarkIcon } from "../note-mark";
import { gridValue, valueOf } from "./columns";
import type { useGridOptions } from "./grid-options";
import { useCellRange } from "./use-cell-range";
type Change = { label: string; enabled: boolean; danger: boolean };
interface Props {
  /** Review state for the current selection. */
  review?: { changes: Map<number, Change>; unavailable: ReactNode; missingCount: number };
  /** Expands the visible range in the requested direction. */
  extend: (direction: "before" | "after") => void;
  /** Narrows the results to matching items. */
  filterBy?: (item: Rule) => void;
  /** Result returned for the current card grid. */
  result: CardGridResults;
  /** Settings that control this operation. */
  options: ReturnType<typeof useGridOptions>;
  /** Ordering applied to the result set. */
  sort?: CardSort;
  /** Changes the ordering of the result rows. */
  sortBy: (key: CardSortColumn) => void;
  /** Current selection in the card grid. */
  selected?: number;
  /** Items checked for the next action. */
  checked: Set<number>;
  /** Prevents interaction while keeping the control visible. */
  disabled: boolean;
  /** Updates membership in the checked selection. */
  checkRow: (index: number, extend: boolean) => void;
  /** Updates membership in the checked selection. */
  check: (ids: number[], checked: boolean, anchor?: number) => void;
  /** Reports the chosen item to the owner. */
  select: (id: number) => void;
  /** Use the layout with room for adjacent panes. */
  wide: boolean;
  /** Display names for card flags. */
  flagLabels: Record<string, string>;
}
export function CardGrid({
  review,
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
  const description = useId();
  const Body = review ? TableBody : RowMenuBody;
  const selectable = review ? rows.filter((row) => review.changes.get(row.id)?.enabled) : rows;
  const deckDrag = useCardDeckDrag();
  const keys = options.columns.map((c) => c.key);
  const showState = keys.includes("state");
  const table = useRef<HTMLTableElement>(null);
  const virtual = useVirtualRows(table, rows, selected, extend, sort, options.reading ? 56 : 32);
  const range = useCellRange(
    rows,
    keys,
    select,
    checkRow,
    table,
    review ? (index, column) => virtual.focus(index, column + 1) : virtual.focus,
    result.page * result.pageSize + rows.length < result.total ? () => extend("after") : undefined,
  );
  const rowDrag = useRowDrag(rows, checked, disabled, check);
  // Scrolling changes the virtual window, not the contents of retained rows.
  // Event handlers must still see the latest selection and drag session.
  const events = useCommittedRef({ range, rowDrag, deckDrag, checkRow, select });
  const count = selectable.filter((r) => checked.has(r.id)).length;
  return (
    <BrowserGrid
      columns={options.columns}
      primary="question"
      layout={options.layout}
      loaded={rows.length}
      statusWidth={review ? 126 : undefined}
      onScrollCapture={virtual.scroll}
      description={
        <p id={description} className="sr-only">
          {review ? (
            "Arrow keys move between cells. Space toggles a pending change. Shift+Space extends the selection."
          ) : (
            <>
              Use arrow keys to move between cells. Hold Shift to extend a range, then copy it.
              Space checks a card. Shift+Space checks or clears rows from the last checkbox, across
              pages. Command+A or Control+A selects all search results. Enter opens the current row.
              Drag up or down to check or clear rows. Drag sideways to select cells for copying.
              Drag a checked card's title onto a sidebar deck to move the checked cards. Move deck
              in the selection toolbar provides the same action with the keyboard.
            </>
          )}
        </p>
      }
      role="grid"
      ref={table}
      aria-label={review ? "Study set cards" : "Cards"}
      aria-describedby={description}
      aria-multiselectable="true"
      aria-rowcount={result.total + 1 + (review?.missingCount ?? 0)}
      aria-colcount={keys.length + (review ? 2 : 1)}
      data-reading={options.reading || undefined}
      data-pinned={options.pinned}
      onCopy={(e) => {
        if (e.target instanceof HTMLElement && e.target.closest("tbody [data-grid-cell]")) {
          e.clipboardData.setData("text/plain", range.copy());
          e.preventDefault();
        }
      }}
    >
      <GridHeader
        review={!!review}
        filterBy={filterBy}
        columns={options.columns}
        layout={options.layout}
        pinned={options.pinned}
        sort={sort}
        sortBy={sortBy}
        count={count}
        total={selectable.length}
        disabled={disabled || !selectable.length}
        checkAll={(value) =>
          check(
            selectable.map((row) => row.id),
            value,
          )
        }
      />
      <Body>
        <VirtualSpacer height={virtual.top} columns={keys.length + (review ? 2 : 1)} />
        {virtual.items.map((item) => {
          const row = item.index;
          const card = rows[row];
          const selectedForBatch = checked.has(card.id);
          return (
            <GridRow
              key={card.id}
              row={row}
              card={card}
              change={review?.changes.get(card.id)}
              measure={virtual.measure}
              inspected={selected === card.id}
              selectedForBatch={selectedForBatch}
              absoluteRow={result.page * result.pageSize + row + 2}
              columns={options.columns}
              reading={options.reading}
              wide={wide}
              showState={showState}
              disabled={disabled || (!!review && !review.changes.get(card.id)?.enabled)}
              flagLabels={flagLabels}
              events={events}
              draggable={deckDrag?.row(card.id, true).draggable}
              activeColumn={range.end.row === row ? range.end.col : -1}
              selection={range.multiple ? range : undefined}
            />
          );
        })}
        <VirtualSpacer height={virtual.bottom} columns={keys.length + (review ? 2 : 1)} />
        {review?.unavailable}
      </Body>
    </BrowserGrid>
  );
}

interface RowProps extends Pick<Props, "wide" | "disabled" | "flagLabels"> {
  /** Individual change being inspected. */
  change?: Change;
  /** Current record in the table. */
  row: number;
  /** Card being displayed or edited. */
  card: CardGridResults["rows"][number];
  /** Quantity plotted by the activity view. */
  measure: ReturnType<typeof useVirtualRows>["measure"];
  /** Whether the details pane is showing this item. */
  inspected: boolean;
  /** Whether this row belongs to the batch selection. */
  selectedForBatch: boolean;
  /** Row position relative to the full result set. */
  absoluteRow: number;
  /** Column definitions in display order. */
  columns: Props["options"]["columns"];
  /** Whether to use the reading layout. */
  reading: boolean;
  /** Show state in the row. */
  showState: boolean;
  /** Column currently receiving keyboard input. */
  activeColumn: number;
  /** Allow this item to initiate a drag. */
  draggable?: boolean;
  /** Items included in the current selection. */
  selection?: ReturnType<typeof useCellRange>;
  /** Handlers shared by the rendered rows. */
  events: RefObject<
    Pick<Props, "select" | "checkRow"> & {
      range: ReturnType<typeof useCellRange>;
      rowDrag: ReturnType<typeof useRowDrag>;
      deckDrag: ReturnType<typeof useCardDeckDrag>;
    }
  >;
}
export function GridRow({
  row,
  card,
  change,
  measure,
  inspected,
  selectedForBatch,
  absoluteRow,
  columns,
  reading,
  wide,
  showState,
  disabled,
  flagLabels,
  events,
  draggable,
  activeColumn,
  selection,
}: RowProps) {
  return (
    <TableRow
      ref={measure}
      data-index={row}
      data-browser-row={card.id}
      aria-rowindex={absoluteRow}
      aria-selected={selectedForBatch}
      data-state={selectedForBatch ? "selected" : undefined}
      data-inspected={inspected || undefined}
    >
      <TableCell className="grid-check py-0">
        <RowCheckbox
          tabIndex={-1}
          aria-label={change ? change.label + " · " + card.question : "Select " + card.question}
          checked={selectedForBatch}
          disabled={disabled}
          onPointerDown={(event) => events.current.rowDrag.start(event, row, true)}
          onClick={(event) => {
            if (events.current.rowDrag.click(event.detail))
              events.current.checkRow(row, event.shiftKey);
          }}
        />
      </TableCell>
      {change && (
        <TableCell
          className={
            "px-2 py-0 text-control " +
            (change.danger
              ? "text-destructive"
              : change.enabled
                ? "text-primary"
                : "text-muted-foreground")
          }
        >
          {change.label}
        </TableCell>
      )}
      {columns.map(({ key, numeric }, col) => {
        const p = { row, col };
        const inRange = selection?.contains(p) ?? false;
        const active = activeColumn === col;
        const value = valueOf(card, key);
        const Cell = key === "question" ? TableHead : TableCell;
        return (
          <Cell
            className="h-table-row px-2 py-0"
            key={key}
            role="gridcell"
            data-column={key}
            dir={key === "noteFld" ? (card.appearance?.sortFieldRtl ? "rtl" : "ltr") : undefined}
            data-numeric={numeric}
            data-grid-cell=""
            data-range={inRange}
            data-edge={inRange ? selection?.edges(p) : undefined}
            aria-selected={inRange || undefined}
            scope={key === "question" ? "row" : undefined}
            tabIndex={key === "question" ? undefined : active ? 0 : -1}
            title={
              reading && key === "question" && card.answer ? value + "\n" + card.answer : value
            }
            onFocus={() => events.current.range.focusCell(p)}
            onKeyDown={(e) => void events.current.range.keyDown(e, p)}
            onPointerDown={(e) => {
              if (!change) events.current.rowDrag.start(e, row);
              if (
                !e.shiftKey &&
                e.target instanceof Element &&
                e.target.closest('[draggable="true"]')
              )
                return;
              if (e.button === 0 && e.pointerType === "mouse") {
                e.preventDefault();
                events.current.range.pointerDown(p, e.shiftKey);
              }
            }}
            onPointerMove={(e) => {
              if (!events.current.rowDrag.active()) events.current.range.enter(p, e.buttons);
            }}
            onClick={(e) => {
              if (events.current.range.click() && events.current.rowDrag.click(e.detail))
                events.current.select(card.id);
            }}
          >
            {key === "question" ? (
              <GridTitleButton
                draggable={draggable}
                onDragStart={(e) => {
                  if (events.current.rowDrag.active()) e.preventDefault();
                  else events.current.deckDrag?.row(card.id, true).onDragStart(e);
                }}
                onDragEnd={() => events.current.deckDrag?.row(card.id, true).onDragEnd()}
                id={(change ? "review-card-" : "card-") + card.id}
                aria-pressed={inspected}
                aria-haspopup={wide ? undefined : "dialog"}
                tabIndex={active ? 0 : -1}
                dir="auto"
                aria-description={
                  [hasNoteMark(card.tags) && "Marked note", reading && card.answer]
                    .filter(Boolean)
                    .join(". ") || undefined
                }
              >
                {hasNoteMark(card.tags) && <NoteMarkIcon marked />}
                {card.flag > 0 && (
                  <CardFlag index={card.flag} label={flagName(card.flag, flagLabels) + " flag"} />
                )}
                {reading ? (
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
              </GridTitleButton>
            ) : key === "noteFld" || key === "answer" ? (
              <BrowserFieldText value={value} appearance={card.appearance} />
            ) : key === "deck" ? (
              <span className="grid-deck flex items-center gap-1.5">
                <DeckMark name={value} />
                <DeckPath name={value} />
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
}
