import { type Virtualizer, defaultRangeExtractor, useVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

// Ref callbacks run while React is still changing the DOM. Reading
// offsetHeight there forces layout repeatedly. ResizeObserver supplies the
// real measurement before paint, including wrapped text and custom fonts.
export function measureRow<T extends Element>(
  element: T,
  entry: ResizeObserverEntry | undefined,
  instance: Virtualizer<HTMLElement, T>,
) {
  const size = entry?.borderBoxSize[0]?.blockSize;
  if (size) return Math.round(size);
  const index = instance.indexFromElement(element);
  return (
    instance.itemSizeCache.get(instance.options.getItemKey(index)) ??
    instance.options.estimateSize(index)
  );
}

// TanStack's default observer also reads clientHeight at mount. Seed a
// viewport instead, then read the actual scrollport after layout. Client
// dimensions include padding and exclude non-overlay scrollbars.
function observeViewport<T extends Element>(
  instance: Virtualizer<HTMLElement, T>,
  resize: (rect: { width: number; height: number }) => void,
) {
  const element = instance.scrollElement;
  if (!element) return;
  const observer = new ResizeObserver(() => {
    resize({ width: element.clientWidth, height: element.clientHeight });
  });
  observer.observe(element);
  return () => observer.disconnect();
}

// Budget extra content by distance. A fixed row count can mount almost
// another viewport of tall deck or reading-mode rows on every visit.
export function overscanRows(estimatedHeight: number) {
  return Math.ceil(112 / estimatedHeight);
}

// Both lists share a scrolling parent with controls above and content below.
// Keep the keyboard target mounted when scrolling or opening a context menu.
export function useCollectionWindow(
  list: RefObject<HTMLElement | null>,
  viewport: string,
  count: number,
  estimate: number,
  getKey: (index: number) => string | number,
  pinned: number,
) {
  "use no memo";
  const enabled = count > 64;
  const [margin, setMargin] = useState(0);
  const pending = useRef<number | null>(null);
  useLayoutEffect(() => {
    const element = list.current;
    const parent = element?.closest<HTMLElement>(viewport);
    if (!enabled || !element || !parent) return;
    function update() {
      if (!element || !parent) return;
      setMargin(
        Math.round(
          element.getBoundingClientRect().top -
            parent.getBoundingClientRect().top +
            parent.scrollTop,
        ),
      );
    }
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    // Include headers that can wrap independently of the list on resize.
    for (
      let node: HTMLElement | null = element;
      node && node !== parent;
      node = node.parentElement
    ) {
      for (
        let sibling = node.previousElementSibling;
        sibling;
        sibling = sibling.previousElementSibling
      )
        observer.observe(sibling);
    }
    return () => observer.disconnect();
  }, [enabled, list, viewport]);
  // oxlint-disable-next-line react/incompatible-library -- TanStack exposes mutable state here. The enclosing hook opts out of memoization.
  const virtual = useVirtualizer({
    enabled,
    count,
    getScrollElement: () => list.current?.closest<HTMLElement>(viewport) ?? null,
    getItemKey: getKey,
    measureElement: measureRow,
    observeElementRect: observeViewport,
    initialRect: { width: 0, height: estimate * 16 },
    estimateSize: () => estimate,
    overscan: overscanRows(estimate),
    scrollMargin: margin,
    useFlushSync: false,
    rangeExtractor(range) {
      const indexes = defaultRangeExtractor(range);
      if (pinned >= 0 && pinned < count && !indexes.includes(pinned)) {
        if (pinned < range.startIndex) indexes.unshift(pinned);
        else indexes.push(pinned);
      }
      return indexes;
    },
  });
  function tryFocus(index: number) {
    const button = list.current?.querySelector<HTMLElement>(
      `[data-index="${index}"] [data-row-focus]`,
    );
    if (!button) return false;
    button.focus();
    return true;
  }
  useLayoutEffect(() => {
    if (pending.current !== null && (pending.current >= count || tryFocus(pending.current)))
      pending.current = null;
  });
  const items = virtual.getVirtualItems();
  let end = margin;
  const visible = items.length
    ? items.map((item) => {
        const gap = Math.max(0, item.start - end);
        end = item.end;
        return { index: item.index, gap };
      })
    : Array.from({ length: enabled ? Math.min(count, 20) : count }, (_, index) => ({
        index,
        gap: 0,
      }));
  return {
    visible,
    bottom: items.length ? Math.max(0, virtual.getTotalSize() - (end - margin)) : 0,
    measure: enabled ? virtual.measureElement : undefined,
    focus(index: number) {
      pending.current = null;
      if (index < 0 || index >= count || tryFocus(index)) return;
      pending.current = index;
      virtual.scrollToIndex(index, { align: "center" });
    },
  };
}
