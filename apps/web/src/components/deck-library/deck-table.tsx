import { useRef, useState } from "react";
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
import { ChevronDown, ChevronRight, ListFilter, Play, Search, X } from "lucide-react";

export function DeckTable({
  tree,
  selected,
  inline,
  select,
  study,
}: {
  tree: ReturnType<typeof useDeckTree>;
  inline: boolean;
  selected: number | undefined;
  select: (id: number) => void;
  study?: (id: number) => void;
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
  const [order, setOrder] = useState<QueueOrder>();
  const searchInput = useRef<HTMLInputElement>(null);
  const flat = Boolean(query.trim()) || availableOnly;
  const sorted = orderQueue(rows, order, flat);
  function sort(column: QueueColumn) {
    setOrder((previous) => {
      if (previous?.column !== column) return { column, direction: "descending" };
      return previous.direction === "descending" ? { column, direction: "ascending" } : undefined;
    });
  }
  return (
    <section className="queue" data-nested={parents.size > 0} data-flat={flat}>
      <header className="panel-heading">
        <div className="queue-title">
          <h2>Study queue</h2>
          <span>
            {rows.length} {rows.length === 1 ? "deck" : "decks"}
          </span>
        </div>
        <div className="queue-tools">
          <Toggle
            variant="outline"
            size="lg"
            pressed={availableOnly}
            onPressedChange={setAvailableOnly}
            className="shrink-0"
          >
            <ListFilter className="size-3.5" aria-hidden="true" /> Available only
          </Toggle>
          <InputGroup className="search">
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
      </header>
      <div className="table-scroll">
        <Table>
          <QueueHead order={order} sort={sort} actions={!!study} />
          <TableBody>
            {sorted.map((deck) => (
              <TableRow
                key={deck.id}
                className={selected === deck.id ? "selected" : ""}
                data-state={selected === deck.id ? "selected" : undefined}
                onClick={() => select(deck.id)}
              >
                <TableHead scope="row" className="h-12 px-1">
                  <div
                    className="deck-tree-cell"
                    style={{ paddingInlineStart: flat ? 0 : deck.depth * 14 }}
                  >
                    {parents.has(deck.id) && !flat ? (
                      <Button
                        variant="ghost"
                        type="button"
                        className="deck-expander"
                        size="icon-xs"
                        aria-expanded={!collapsed.has(deck.id)}
                        aria-label={(collapsed.has(deck.id) ? "Expand " : "Collapse ") + deck.name}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(deck.id);
                        }}
                      >
                        {collapsed.has(deck.id) ? <ChevronRight /> : <ChevronDown />}
                      </Button>
                    ) : (
                      <span className="tree-spacer" aria-hidden="true" />
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-w-0 max-w-full justify-start px-1"
                      title={path(deck.id)}
                      aria-label={deck.name}
                      id={"deck-" + deck.id}
                      aria-haspopup={inline ? undefined : "dialog"}
                      type="button"
                      aria-pressed={selected === deck.id}
                    >
                      <DeckMark name={(path(deck.id) ?? deck.name).split(" / ")[0]} />
                      <span className="flex min-w-0 flex-col items-start">
                        <span className="truncate">
                          {flat && deck.parentId ? path(deck.id) : deck.name}
                        </span>
                        {(deck.filtered || deck.parentId) && (
                          <span
                            className={
                              deck.filtered
                                ? "text-caption font-normal text-muted-foreground"
                                : "deck-parent-caption text-caption font-normal text-muted-foreground"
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
                <TableCell className="deck-path px-1 py-0" title={path(deck.id)}>
                  {deck.parentId ? path(deck.parentId) : "—"}
                </TableCell>
                {(["new", "learning", "review"] as const).map((key) => (
                  <TableCell key={key} className="px-1 py-0">
                    <span className={"count " + (deck[key] ? key : "queue-zero")}>{deck[key]}</span>
                  </TableCell>
                ))}
                <TableCell className="deck-available px-1 py-0">
                  <span
                    className={
                      "count " +
                      (deck.new + deck.learning + deck.review ? "queue-ready" : "queue-zero")
                    }
                  >
                    {deck.new + deck.learning + deck.review}
                  </span>
                </TableCell>
                <TableCell className="px-1 py-0">
                  <span className="count deck-total">{deck.total}</span>
                </TableCell>
                {study && (
                  <TableCell className="w-20 py-0 text-right">
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label={"Study " + deck.name}
                      disabled={deck.new + deck.learning + deck.review === 0}
                      onClick={(event) => {
                        event.stopPropagation();
                        study(deck.id);
                      }}
                    >
                      <Play data-icon="inline-start" />
                      <span className="max-[600px]:sr-only">Study</span>
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            ))}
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
    </section>
  );
}
