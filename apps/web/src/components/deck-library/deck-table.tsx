import { useCollectionWindow } from "../../lib/use-collection-window";
import { Fragment, memo, useCallback, useLayoutEffect, type RefObject } from "react";
import { useRowMotion } from "@orbit/ui/hooks/use-row-motion";
import { PhaseBar } from "@orbit/ui/components/phase-bar";
import { Kbd } from "@orbit/ui/components/ui/kbd";
import { KeyHint } from "@orbit/ui/components/key-hint";
import { PaneHeader } from "@orbit/ui/components/pane-header";
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyEvent } from "react";
import { QueueHead } from "./queue-head";
import { orderQueue, type QueueOrder, type QueueColumn } from "./queue-order";
import { ResultMessage } from "@orbit/ui/components/result-message";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@orbit/ui/components/ui/input-group";
import { Button } from "@orbit/ui/button";
import { Toggle } from "@orbit/ui/components/ui/toggle";
import { Table, TableHead, TableCell, TableRow, TableBody } from "@orbit/ui/components/ui/table";
import { DeckMark } from "./deck-mark";
import type { useDeckTree } from "./use-deck-tree";
import { ArrowUpRight, ChevronRight, ListFilter, Play, Search, X } from "lucide-react";

interface QueueProps {
  tree: ReturnType<typeof useDeckTree>;
  inline: boolean;
  selected: number | undefined;
  action: "study" | "browse";
}
interface QueueActions {
  select: (id: number) => void;
  open: (id: number) => void;
}

export function DeckTable({
  active,
  select,
  open,
  ...queue
}: QueueProps & QueueActions & { active: boolean }) {
  // Navigation changes the workspace callbacks and shortcut ownership,
  // but neither changes the virtual window or any of its cells.
  const actions = useRef({ select, open });
  useLayoutEffect(() => {
    actions.current = { select, open };
  }, [select, open]);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!active) return;
    function search(event: KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.isComposing ||
        event.defaultPrevented
      )
        return;
      if (
        document.querySelector('[aria-modal="true"],[role="menu"],[data-slot="popover-content"]') ||
        (event.target instanceof Element &&
          event.target.closest('input,select,textarea,[contenteditable=true],[role="textbox"]'))
      )
        return;
      event.preventDefault();
      searchInput.current?.focus();
    }
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, [active]);
  return <Queue {...queue} actions={actions} searchInput={searchInput} />;
}

const Queue = memo(function Queue({
  tree,
  selected,
  inline,
  action,
  actions,
  searchInput,
}: QueueProps & {
  actions: RefObject<QueueActions>;
  searchInput: RefObject<HTMLInputElement | null>;
}) {
  const {
    query,
    setQuery,
    availableOnly,
    setAvailableOnly,
    collapsed,
    parents,
    rows,
    path,
    toggle,
  } = tree;
  const study = action === "study";
  const motion = useRowMotion();
  const [order, setOrder] = useState<QueueOrder>();
  const flat = Boolean(query.trim()) || availableOnly;
  const sorted = orderQueue(rows, order, flat);
  const [focused, setFocused] = useState<number>();
  const rowKey = useCallback((index: number) => sorted[index].id, [sorted]);
  const windowed = useCollectionWindow(
    motion.body,
    ".library-column > .content",
    sorted.length,
    52,
    rowKey,
    focused === undefined ? -1 : sorted.findIndex((row) => row.id === focused),
  );
  function spacer(height: number) {
    return (
      height > 0 && (
        <TableRow aria-hidden="true" className="border-0 hover:bg-transparent" style={{ height }}>
          <TableCell className="p-0" colSpan={7} />
        </TableRow>
      )
    );
  }
  function navigate(event: ReactKeyEvent<HTMLElement>) {
    if (
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const searching = target === searchInput.current;

    if (searching && event.key === "Escape") {
      setQuery("");
      return;
    }
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!step || !sorted.length) return;
    const index = searching ? -1 : Number(target.closest("tr")?.dataset.index);
    if (!searching && target.id !== "deck-" + sorted[index]?.id) return;
    event.preventDefault();
    if (index === 0 && step < 0) {
      searchInput.current?.focus();
      return;
    }
    const next = searching
      ? step === 1
        ? 0
        : sorted.length - 1
      : Math.min(index + step, sorted.length - 1);
    windowed.focus(next);
  }
  function sort(column: QueueColumn) {
    motion.beforeReorder();
    setOrder((previous) => {
      if (previous?.column !== column) return { column, direction: "descending" };
      return previous.direction === "descending" ? { column, direction: "ascending" } : undefined;
    });
  }
  return (
    <section onKeyDown={navigate} className="queue" data-nested={parents.size > 0} data-flat={flat}>
      <PaneHeader
        size="title"
        className="panel-heading border-0 px-0 py-0"
        title="Study queue"
        detail={rows.length + (rows.length === 1 ? " deck" : " decks")}
      >
        <div className="queue-tools">
          <Toggle
            variant="outline"
            size="lg"
            pressed={availableOnly}
            onPressedChange={(checked) => {
              motion.beforeReorder();
              setAvailableOnly(checked);
            }}
            className="shrink-0"
          >
            <ListFilter className="size-3.5" aria-hidden="true" /> Available only
          </Toggle>
          <InputGroup className="search @min-[601px]:max-w-48">
            <InputGroupInput
              ref={searchInput}
              type="search"
              aria-label="Find deck"
              placeholder="Find deck"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            {!query && (
              <InputGroupAddon align="inline-end" className="deck-search-hint">
                <Kbd>/</Kbd>
              </InputGroupAddon>
            )}
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Clear deck search"
                  onClick={() => {
                    setQuery("");
                    searchInput.current?.focus();
                  }}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>
      </PaneHeader>
      <div className="table-scroll">
        <Table aria-rowcount={sorted.length + 1}>
          <QueueHead order={order} sort={sort} />
          <TableBody ref={motion.body}>
            {windowed.visible.map(({ index, gap }) => {
              const deck = sorted[index];
              const enabled = !study || deck.new + deck.learning + deck.review > 0;
              return (
                <Fragment key={deck.id}>
                  {spacer(gap)}
                  <TableRow
                    data-index={index}
                    aria-rowindex={index + 2}
                    ref={windowed.measure}
                    onFocus={() => setFocused(deck.id)}
                    className={
                      selected === deck.id
                        ? "selected"
                        : "has-aria-expanded:bg-transparent has-aria-expanded:hover:bg-muted/50"
                    }
                    data-state={selected === deck.id ? "selected" : undefined}
                    onClick={() => actions.current.select(deck.id)}
                  >
                    <TableHead
                      scope="row"
                      className="h-13 pr-1 pl-3 @max-[601px]:pl-1 @max-[512px]:h-11"
                    >
                      <div
                        className="deck-tree-cell"
                        style={{
                          paddingInlineStart: flat ? 0 : "min(" + deck.depth * 16 + "px, 30%)",
                        }}
                      >
                        {parents.has(deck.id) && !flat ? (
                          <Button
                            variant="ghost"
                            type="button"
                            className="deck-expander aria-expanded:bg-transparent aria-expanded:hover:bg-muted"
                            size="icon-xs"
                            aria-expanded={!collapsed.has(deck.id)}
                            aria-label={
                              (collapsed.has(deck.id) ? "Expand " : "Collapse ") + deck.name
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              motion.beforeReorder();
                              toggle(deck.id);
                            }}
                          >
                            <ChevronRight
                              className={collapsed.has(deck.id) ? undefined : "rotate-90"}
                            />
                          </Button>
                        ) : (
                          <span className="tree-spacer" aria-hidden="true" />
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-auto min-h-8 min-w-0 max-w-full justify-start gap-3.5 px-1 text-ink hover:bg-transparent"
                          title={path(deck.id)}
                          aria-label={deck.name}
                          aria-description={deck.parentId ? path(deck.parentId) : undefined}
                          data-row-focus=""
                          aria-keyshortcuts={enabled ? "Meta+Enter Control+Enter" : undefined}
                          onKeyDown={(event) => {
                            if (
                              !enabled ||
                              event.key !== "Enter" ||
                              !(event.metaKey || event.ctrlKey) ||
                              event.altKey ||
                              event.shiftKey ||
                              event.nativeEvent.isComposing
                            )
                              return;
                            event.preventDefault();
                            if (!event.repeat) actions.current.open(deck.id);
                          }}
                          id={"deck-" + deck.id}
                          aria-haspopup={inline ? undefined : "dialog"}
                          type="button"
                          aria-pressed={selected === deck.id}
                        >
                          <DeckMark mini={false} name={tree.paths.get(deck.id) ?? deck.name} />
                          <span className="flex min-w-0 flex-col items-start">
                            <span className="max-w-full truncate text-[14px] font-semibold">
                              {flat && deck.parentId ? path(deck.id) : deck.name}
                            </span>
                            {(deck.filtered || (!flat && deck.parentId)) && (
                              <span
                                className={
                                  deck.filtered
                                    ? "text-caption font-normal text-muted-foreground"
                                    : "max-w-full truncate text-caption font-normal text-muted-foreground"
                                }
                              >
                                {deck.filtered
                                  ? "Filtered deck"
                                  : deck.parentId
                                    ? path(deck.parentId)
                                    : ""}
                              </span>
                            )}
                          </span>
                        </Button>
                      </div>
                    </TableHead>
                    {(["new", "learning", "review"] as const).map((key) => (
                      <TableCell key={key} className="px-1 py-0 @max-[512px]:pb-2.5">
                        <span className={"count " + (deck[key] ? key : "queue-zero")}>
                          {deck[key]}
                        </span>
                      </TableCell>
                    ))}
                    <TableCell className="deck-available px-1 py-0">
                      <div
                        className="available-measure"
                        title={`${deck.new + deck.learning + deck.review} of ${deck.total} cards available`}
                      >
                        <PhaseBar counts={deck} total={deck.total} />
                        <span
                          className={
                            "count " +
                            (deck.new + deck.learning + deck.review ? "queue-ready" : "queue-zero")
                          }
                        >
                          {deck.new + deck.learning + deck.review}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="px-1 py-0 @max-[512px]:pb-2.5">
                      <span className="count deck-total">{deck.total}</span>
                    </TableCell>
                    <TableCell className="py-0 pr-3 pl-0 text-right @max-[601px]:pr-2">
                      <Button
                        variant="ghost"
                        className="rounded-full px-2.5 font-medium text-subtle @max-[512px]:min-h-8 @max-[360px]:min-w-8 enabled:bg-muted/50 enabled:hover:bg-selected enabled:hover:text-accent-foreground"
                        size="sm"
                        data-study={study ? "" : undefined}
                        aria-label={(study ? "Study " : "Browse cards in ") + deck.name}
                        disabled={!enabled}
                        onClick={(event) => event.stopPropagation()}
                        action={() => actions.current.open(deck.id)}
                      >
                        {study ? (
                          <Play
                            className="size-3 fill-current group-enabled/button:text-primary"
                            data-icon="inline-start"
                          />
                        ) : (
                          <ArrowUpRight className="size-3.5" data-icon="inline-start" />
                        )}
                        <span className="@max-[360px]:sr-only">{study ? "Study" : "Browse"}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                </Fragment>
              );
            })}
            {spacer(windowed.bottom)}
          </TableBody>
        </Table>
      </div>
      {!rows.length && (
        <ResultMessage
          action={
            (availableOnly || query) && (
              <Button
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setAvailableOnly(false);
                  searchInput.current?.focus();
                }}
              >
                Clear filters
              </Button>
            )
          }
        >
          {availableOnly && !query ? "No decks have cards available today." : "No matching decks."}
        </ResultMessage>
      )}
      <footer className="deck-keybar">
        <KeyHint keys={["↑", "↓"]}>Navigate</KeyHint>
        <KeyHint keys={["↵"]}>Inspect</KeyHint>
        <KeyHint keys={[navigator.platform.includes("Mac") ? "⌘" : "Ctrl", "↵"]}>
          {study ? "Study" : "Browse"}
        </KeyHint>
      </footer>
    </section>
  );
});
