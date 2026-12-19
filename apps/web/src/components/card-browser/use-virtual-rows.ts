import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type RefObject,
  type UIEvent,
} from "react";
import { measureRow, overscanRows } from "../../lib/use-collection-window";
import type { CardSort } from "@orbit/contracts";
import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual";

// Exclude both the toolbar (scrollport padding) and sticky column headers from the
// space available for rows when scrolling a keyboard target into view.
function observeGridViewport<T extends Element>(
  instance: Virtualizer<HTMLElement, T>,
  resize: (rect: { width: number; height: number }) => void,
) {
  const viewport = instance.scrollElement;
  if (!viewport) return;
  const header = viewport.querySelector("thead");
  const observer = new ResizeObserver(([{ contentRect }]) => {
    resize({
      width: Math.round(contentRect.width),
      height: Math.max(0, Math.floor(contentRect.height) - (header?.offsetHeight ?? 0)),
    });
  });
  observer.observe(viewport);
  return () => observer.disconnect();
}

export function useVirtualRows(
  table: RefObject<HTMLTableElement | null>,
  rows: { id: number }[],
  selected: number | undefined,
  extend: (direction: "before" | "after") => void,
  sort: CardSort | undefined,
  rowHeight = 32,
) {
  "use no memo";
  // TanStack exposes a mutable instance; this hook explicitly opts out of compiler memoization.
  const getItemKey = useCallback((index: number) => rows[index].id, [rows]);
  // oxlint-disable-next-line react/incompatible-library
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => table.current?.parentElement ?? null,
    estimateSize: () => rowHeight,
    getItemKey,
    measureElement: measureRow,
    observeElementRect: observeGridViewport,
    initialRect: { width: 0, height: rowHeight * 16 },
    overscan: overscanRows(rowHeight),
    // Commit the visible range on the scroll event, before painting. Rows
    // that remain in the viewport are memoized, including in compact Notes.
    useFlushSync: true,
  });
  const lastHeight = useRef(rowHeight);
  const previousFirst = useRef<{ id: number } | undefined>(undefined);
  const previousSort = useRef(sort);
  const previousSelected = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (rowHeight === lastHeight.current) return;
    lastHeight.current = rowHeight;
    previousSelected.current = undefined;
    virtual.measure();
  }, [virtual, rowHeight]);
  const pendingFocus = useRef<{ index: number; column: number } | null>(null);
  function focusPending() {
    const pending = pendingFocus.current;
    if (!pending) return;
    const row = table.current?.querySelector<HTMLElement>('[data-index="' + pending.index + '"]');
    const cell = row?.children[pending.column + 1] as HTMLElement | undefined;
    if (!cell) return;
    pendingFocus.current = null;
    (cell.querySelector<HTMLElement>("button") ?? cell).focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    focusPending();
  });
  const fillViewport = useEffectEvent((container: HTMLElement) => {
    // Suspense hides the old table during a search. A zero-sized
    // viewport is not an underfilled page of the previous result set.
    const height = container.clientHeight;
    if (height > 0 && table.current?.offsetHeight && container.scrollHeight <= height + 64) {
      extend("after");
      extend("before");
    }
  });
  // Read dimensions after layout. Selection, inspector and drag changes
  // don't affect pagination. A resized viewport or shorter rows can.
  useEffect(() => {
    const element = table.current;
    const container = element?.parentElement;
    if (!element || !container) return;
    const observer = new ResizeObserver(() => fillViewport(container));
    observer.observe(container);
    observer.observe(element);
    return () => observer.disconnect();
  }, [rows, table]);
  useLayoutEffect(() => {
    // Only a prepended page retains the old row objects. Reversing a sort
    // can move the same IDs to the opposite end of a brand new result.
    const first = previousFirst.current;
    const oldIndex = first ? rows.indexOf(first) : -1;
    if (oldIndex > 0) virtual.scrollToOffset((virtual.scrollOffset ?? 0) + oldIndex * rowHeight);
    previousFirst.current = rows[0];
    if (sort !== previousSort.current) previousSelected.current = undefined;
    previousSort.current = sort;
  }, [rows, virtual, rowHeight, sort]);
  useLayoutEffect(() => {
    if (selected === undefined || selected === previousSelected.current) return;
    const index = rows.findIndex((row) => row.id === selected);
    // The initial selection is already visible at the top. Scrolling to
    // it again forces a second scroll-range read during the first frame.
    if (index === 0 && virtual.scrollOffset === 0) {
      previousSelected.current = selected;
      return;
    }
    if (index >= 0) {
      const frame = requestAnimationFrame(() => {
        previousSelected.current = selected;
        virtual.scrollToIndex(index, { align: "auto" });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [selected, rows, virtual, rowHeight, sort]);
  const items = virtual.getVirtualItems();
  return {
    items,
    measure: virtual.measureElement,
    top: items[0]?.start ?? 0,
    bottom: virtual.getTotalSize() - (items.at(-1)?.end ?? 0),
    scroll(event: UIEvent) {
      const element = event.target;
      if (!(element instanceof HTMLElement) || element !== table.current?.parentElement) return;
      if (element.scrollHeight - element.scrollTop - element.clientHeight < 250) extend("after");
      else if (element.scrollTop < 80) extend("before");
    },
    focus(index: number, column = 0) {
      pendingFocus.current = null;
      const existing = table.current?.querySelector<HTMLElement>('[data-index="' + index + '"]');
      const container = table.current?.parentElement;
      if (existing && container) {
        const bounds = existing.getBoundingClientRect();
        const viewport = container.getBoundingClientRect();
        const headerBottom =
          table.current?.tHead?.querySelector("th")?.getBoundingClientRect().bottom ?? viewport.top;
        if (bounds.top >= headerBottom && bounds.bottom <= viewport.bottom) {
          const cell = existing.children[column + 1] as HTMLElement;
          (cell.querySelector<HTMLElement>("button") ?? cell).focus({ preventScroll: true });
          return;
        }
      }
      pendingFocus.current = { index, column };
      virtual.scrollToIndex(index, { align: "auto" });
      requestAnimationFrame(focusPending);
    },
  };
}
