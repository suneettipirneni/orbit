import { useEffect, useLayoutEffect, useRef, type RefObject, type UIEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

export function useVirtualRows(
  table: RefObject<HTMLTableElement | null>,
  rows: { id: number }[],
  selected: number | undefined,
  extend: (direction: "before" | "after") => void,
  rowHeight = 32,
) {
  "use no memo";
  // TanStack exposes a mutable instance; this hook explicitly opts out of compiler memoization.
  // oxlint-disable-next-line react/incompatible-library
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => table.current?.parentElement ?? null,
    estimateSize: () => rowHeight,
    getItemKey: (index) => rows[index].id,
    overscan: 8,
    useFlushSync: false,
  });
  const lastHeight = useRef(rowHeight);
  const previousFirst = useRef<number | undefined>(undefined);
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
  useEffect(() => {
    const container = table.current?.parentElement;
    if (container && container.scrollHeight <= container.clientHeight + 64) {
      extend("after");
      extend("before");
    }
  }, [rows, table, extend]);
  useLayoutEffect(() => {
    const oldIndex = rows.findIndex((row) => row.id === previousFirst.current);
    if (oldIndex > 0) virtual.scrollToOffset((virtual.scrollOffset ?? 0) + oldIndex * rowHeight);
    previousFirst.current = rows[0]?.id;
  }, [rows, virtual, rowHeight]);
  useLayoutEffect(() => {
    if (selected === undefined || selected === previousSelected.current) return;
    const index = rows.findIndex((row) => row.id === selected);
    if (index >= 0) {
      const frame = requestAnimationFrame(() => {
        previousSelected.current = selected;
        virtual.scrollToIndex(index, { align: "auto" });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [selected, rows, virtual, rowHeight]);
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
        const header = table.current?.tHead?.getBoundingClientRect().height ?? 0;
        if (bounds.top >= viewport.top + header && bounds.bottom <= viewport.bottom) {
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
