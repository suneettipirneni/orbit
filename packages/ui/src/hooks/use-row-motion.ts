import { useLayoutEffect, useRef } from "react";

/** Record only explicit reorders. Search, scrolling and data refresh stay immediate. */
export function useRowMotion() {
  const body = useRef<HTMLTableSectionElement>(null);
  const positions = useRef(new Map<HTMLTableRowElement, number>());
  const running = useRef(new Set<Animation>());

  function beforeReorder() {
    if (!body.current || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rows = Array.from(body.current.rows);
    for (const row of rows) {
      positions.current.set(row, row.getBoundingClientRect().top);
    }
    // A second sort starts where the previous animation was interrupted.
    for (const animation of running.current) animation.cancel();
    running.current.clear();
  }

  useLayoutEffect(() => {
    if (!positions.current.size || !body.current) return;
    const moves = [];
    const viewport = body.current.closest('[data-slot="table-container"]')?.getBoundingClientRect();
    const topEdge = Math.max(0, viewport?.top ?? 0);
    const bottom = Math.min(innerHeight, viewport?.bottom ?? innerHeight);
    for (const [row, top] of positions.current) {
      if (!row.isConnected) continue;
      const rect = row.getBoundingClientRect();
      const delta = top - rect.top;
      if (!delta || rect.bottom > bottom || rect.top < topEdge) continue;
      // Indicate direction while keeping the center of each button clickable.
      moves.push({ row, offset: Math.sign(delta) * Math.min(Math.abs(delta), rect.height / 5, 8) });
    }
    positions.current.clear();
    const style = getComputedStyle(body.current);
    const duration = parseFloat(style.getPropertyValue("--motion-travel"));
    const easing = style.getPropertyValue("--ease-settle").trim();
    for (const { row, offset } of moves) {
      const animation = row.animate(
        [
          { translate: "0 " + offset + "px", opacity: 0.45 },
          { translate: "0 0", opacity: 1 },
        ],
        { id: "orbit-reorder", duration, easing },
      );
      running.current.add(animation);
      animation.onfinish = animation.oncancel = () => running.current.delete(animation);
    }
  });
  return { body, beforeReorder };
}
